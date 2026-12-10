import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.aniketnegi.dishledger",
  appName: "Dish Ledger",
  webDir: "dist",
  server: {
    // Load the live desk so sign-in and the API keep working. The ledger has
    // no offline mode, so the app always talks to the deployed server.
    url: "https://aniketnegi12-dish-ledger.vercel.app",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
