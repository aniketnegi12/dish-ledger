import { useEffect, useState } from "react";
import { useToast } from "../App";
import { copyText } from "../lib/clipboard";
import { IconCheck, IconCopy } from "./Icons";

type Props = {
  text: string;
  label?: string;
  ariaLabel?: string;
  small?: boolean;
  tone?: "icon" | "chip";
};

export default function CopyButton({ text, label, ariaLabel, small, tone = "icon" }: Props) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const onClick = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      toast({ title: "Copied", message: text.length > 42 ? `${text.slice(0, 42)}…` : text, tone: "success" });
    } else {
      toast({ title: "Could not copy", message: "Select the text and copy it manually.", tone: "error" });
    }
  };

  return (
    <button
      type="button"
      className={`copy-btn copy-btn--${tone} ${small ? "copy-btn--small" : ""} ${copied ? "is-copied" : ""}`}
      onClick={onClick}
      aria-label={ariaLabel || `Copy ${label || text}`}
      title={`Copy ${label || text}`}
    >
      {copied ? <IconCheck size={small ? 13 : 15} /> : <IconCopy size={small ? 13 : 15} />}
      {label ? <span>{copied ? "Copied" : label}</span> : null}
    </button>
  );
}
