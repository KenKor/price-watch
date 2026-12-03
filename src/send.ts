// The send guard. Every outward send (an alert, a claim) is a dry run unless the command carries
// --confirm. The guard decides the mode; channels do the sending. No channel sends yet (#2).

export type SendMode = "dry-run" | "confirmed";

export interface SendOptions {
  /** True only when the human passed --confirm on this command. */
  confirm: boolean;
}

export interface SendResult {
  mode: SendMode;
  /** How many items left this machine. Always 0 until a channel exists. */
  sent: number;
  message: string;
}

/** The mode a send runs in: a dry run unless confirmed. */
export function sendMode(options: SendOptions): SendMode {
  return options.confirm === true ? "confirmed" : "dry-run";
}

/** Runs a send under the guard. Nothing is sent: no channel can send yet. */
export function guardedSend(options: SendOptions): SendResult {
  const mode = sendMode(options);
  if (mode === "dry-run") {
    return {
      mode,
      sent: 0,
      message: "Dry run: nothing was sent. A real send needs --confirm.",
    };
  }
  return {
    mode,
    sent: 0,
    message: "No channel can send yet: nothing was sent.",
  };
}
