// The send guard. Every outward send (an alert, a claim) is a dry run unless the human confirmed it:
// --confirm on the command *and* the marker .price-watch/confirmed in the project, which only the
// human creates. The guard checks the marker itself and consumes it when a real send is attempted,
// so the gate holds however price-watch is started (PRD watch-shop-a, D-4). A shop whose kill
// switch is on is held back even then (decision 21). The guard decides; the channel sends.
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { killSwitchOn, type Shop, shopFile } from "./shop.ts";

/** The human's one-shot approval for one confirmed send, relative to the project directory. */
export const MARKER = ".price-watch/confirmed";

/**
 * - `dry-run`: the channel was not called (no --confirm, or every shop's kill switch is on).
 * - `refused`: --confirm without the marker; the channel was not called.
 * - `confirmed`: the marker was consumed and the channel was called.
 */
export type SendMode = "dry-run" | "refused" | "confirmed";

export interface SendOptions {
  /** True only when the human passed --confirm on this command. */
  confirm: boolean;
  /** The project directory, which holds the marker. */
  projectDir: string;
  /** The shops this send would send for. */
  shops: Shop[];
}

export interface SendResult<T = void> {
  mode: SendMode;
  /** What to tell the human about the guard's decision, one line each. */
  lines: string[];
  /** What the channel returned, such as the promise of an SMTP send; set only when `mode` is `confirmed`. */
  sent?: T;
}

/** Sends for the shops the guard cleared. Called at most once, after the marker is deleted. */
export type Channel<T = void> = (shops: Shop[]) => T;

/** Whether the human's marker is in `projectDir`: their approval of one confirmed send. */
export function markerExists(projectDir: string): boolean {
  return existsSync(join(projectDir, MARKER));
}

const REFUSED: SendResult<never> = {
  mode: "refused",
  lines: [`no confirmation marker: create ${MARKER} to approve this one send`],
};

/**
 * Runs a send under the guard. A dry run, a refusal and a kill-switch dry run leave the marker
 * alone. A confirmed send deletes it immediately before calling `channel`, so a failed send does
 * not keep it: the human creates a new one to retry. Run every check that can refuse a send before
 * calling this, so a refusal never uses up the human's approval.
 */
export function guardedSend<T = void>(options: SendOptions, channel: Channel<T>): SendResult<T> {
  if (!options.confirm) {
    return { mode: "dry-run", lines: ["Dry run: nothing was sent. A real send needs --confirm."] };
  }
  if (!markerExists(options.projectDir)) return REFUSED;

  const held = options.shops.filter(killSwitchOn);
  const cleared = options.shops.filter((shop) => !killSwitchOn(shop));
  const lines = held.map((shop) => `${shop.name}: dry_run is true in ${shopFile(shop)}; nothing was sent.`);
  if (cleared.length === 0) return { mode: "dry-run", lines };

  try {
    unlinkSync(join(options.projectDir, MARKER)); // one marker, one send
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return REFUSED;
    throw error;
  }
  const sent = channel(cleared);
  return { mode: "confirmed", lines, sent };
}
