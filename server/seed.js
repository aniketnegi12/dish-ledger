import { all, audit, get, run, tx } from "./db.js";
import { hashPassword } from "./auth.js";
import { recordPaymentCore } from "./ledger.js";
import { addDays, localToday } from "./utils.js";

export const DEFAULT_PACKAGES = [
  {
    name: "Dish Family",
    price_paise: 25000,
    duration_days: 30,
    channels: 120,
    description: "Everyday entertainment: Hindi GEC, news, music and kids.",
  },
  {
    name: "Dish Super Family",
    price_paise: 35000,
    duration_days: 30,
    channels: 180,
    description: "Family pack plus movies and regional entertainment.",
  },
  {
    name: "Dish Max HD",
    price_paise: 49000,
    duration_days: 30,
    channels: 240,
    description: "HD sports, movies and infotainment bundle.",
  },
  {
    name: "Zing Super FTA",
    price_paise: 15000,
    duration_days: 30,
    channels: 75,
    description: "Free-to-air essentials with popular Hindi channels.",
  },
];

export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";

/**
 * Every account starts with the same four packages, so a new ledger is not
 * empty and nobody shares another account's package list.
 */
export async function createDefaultPackages(ownerId) {
  const count = await get(`SELECT COUNT(*) AS n FROM packages WHERE owner_id = ?`, ownerId);
  if (Number(count.n) > 0) return 0;
  for (const pkg of DEFAULT_PACKAGES) {
    await run(
      `INSERT INTO packages (owner_id, name, price_paise, duration_days, channels, description)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ownerId,
      pkg.name,
      pkg.price_paise,
      pkg.duration_days,
      pkg.channels,
      pkg.description,
    );
  }
  return DEFAULT_PACKAGES.length;
}

async function seedUsers() {
  const count = await get(`SELECT COUNT(*) AS n FROM users`);
  if (Number(count.n) > 0) return false;
  const info = await run(
    `INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, 'admin')`,
    ADMIN_USERNAME,
    "Shop Admin",
    hashPassword(ADMIN_PASSWORD),
  );
  const id = Number(info.lastInsertRowid);
  await run(`INSERT INTO user_roles (user_id, role, ledger_id) VALUES (?, 'admin', ?)`, id, id);
  return true;
}

function demoEnabled() {
  const flag = process.env.SEED_DEMO;
  if (flag === "false") return false;
  if (flag === "true") return true;
  // Demo subscribers belong in development; a real shop should start empty
  // unless someone explicitly asks for sample rows.
  return process.env.NODE_ENV !== "production";
}

async function seedDemo(ownerId) {
  if (!demoEnabled()) return;
  const count = await get(`SELECT COUNT(*) AS n FROM subscribers WHERE owner_id = ?`, ownerId);
  if (Number(count.n) > 0) return;

  const packages = await all(`SELECT * FROM packages WHERE owner_id = ? ORDER BY price_paise`, ownerId);
  if (!packages.length) return;
  const byName = (name) => packages.find((p) => p.name === name) || packages[0];
  const today = localToday();

  const people = [
    {
      name: "Ramesh Kumar",
      vcNo: "VC-10231",
      stbNo: "STB-8890123",
      mobile: "9811023456",
      address: "House 42, Sector 12, Dwarka",
      pkg: byName("Dish Super Family"),
      payments: [42, 12],
      amount: 350,
    },
    {
      name: "Sunita Devi",
      vcNo: "VC-10232",
      stbNo: "STB-8890124",
      mobile: "9871456780",
      address: "B-17, Lajpat Nagar II",
      pkg: byName("Dish Family"),
      payments: [44],
      amount: 250,
    },
    {
      name: "Imran Khan",
      vcNo: "VC-10233",
      stbNo: "STB-8890125",
      mobile: "9953001122",
      address: "Flat 8C, Okhla Phase 1",
      pkg: byName("Dish Family"),
      payments: [28],
      amount: 250,
    },
    {
      name: "Priya Sharma",
      vcNo: "VC-10234",
      stbNo: "STB-8890126",
      mobile: "9899887766",
      address: "22, Rohini Sector 7",
      pkg: byName("Zing Super FTA"),
      payments: [95],
      amount: 150,
      status: "deactivated",
    },
    {
      name: "Mahesh Patel",
      vcNo: "VC-10235",
      stbNo: "STB-8890127",
      mobile: "9711223344",
      address: "Shop 4, Karol Bagh Market",
      pkg: byName("Dish Max HD"),
      payments: [30, 0],
      amount: 490,
    },
    {
      name: "Anjali Verma",
      vcNo: "VC-10236",
      stbNo: "STB-8890128",
      mobile: "9812345678",
      address: "C-9, Vasant Kunj",
      pkg: byName("Dish Super Family"),
      payments: [5],
      amount: 350,
    },
  ];

  for (const person of people) {
    await tx(async () => {
      const info = await run(
        `INSERT INTO subscribers
          (owner_id, name, vc_no, stb_no, mobile, address, status, package_id, activation_date, next_renewal_date)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL)`,
        ownerId,
        person.name,
        person.vcNo,
        person.stbNo,
        person.mobile,
        person.address,
        person.pkg.id,
        addDays(today, -120),
      );
      const id = Number(info.lastInsertRowid);
      for (const daysAgo of person.payments) {
        await recordPaymentCore(
          {
            subscriberId: id,
            amountPaise: person.amount * 100,
            packageId: person.pkg.id,
            paidOn: addDays(today, -daysAgo),
            method: daysAgo % 2 ? "cash" : "upi",
            note: daysAgo === 0 ? "Renewal at counter" : null,
          },
          ownerId,
          ownerId,
        );
      }
      if (person.status === "deactivated") {
        await run(`UPDATE subscribers SET status = 'deactivated' WHERE id = ? AND owner_id = ?`, id, ownerId);
      }
      await audit({
        entity: "subscriber",
        entityId: id,
        action: "create",
        summary: `${person.name} added (demo record)`,
        actorId: ownerId,
        ownerId,
      });
    });
  }
}

export async function ensureSeed() {
  const createdAdmin = await seedUsers();
  const admin = await get(`SELECT id FROM users ORDER BY id LIMIT 1`);
  if (admin) {
    await createDefaultPackages(admin.id);
    await seedDemo(admin.id);
  }
  return { createdAdmin };
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith("seed.js");
if (isDirectRun) {
  const { createdAdmin } = await ensureSeed();
  console.log(
    createdAdmin
      ? `Admin created — username "${ADMIN_USERNAME}", password "${ADMIN_PASSWORD}". Change it after signing in.`
      : "Seed complete. Existing data was left untouched.",
  );
  console.log(`Database: ${process.env.DB_PATH || "data/dish-ledger.db"}`);
}
