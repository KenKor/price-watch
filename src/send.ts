// The send guard. Every outward send (an alert, a claim) is a dry run unless the human confirmed it:
// --confirm on the command *and* the marker .price-watch/confirmed in the project, which only the
// human creates. The guard checks the marker itself and consumes it when a real send is attempted,
// so the gate holds however price-watch is started (PRD watch-shop-a, D-4). A shop whose file has
// `dry_run: true` is held back even then (decision 21). The guard decides; channels do the sending.
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { isDryRun, type Shop, shopFile } from "./shop.ts";

/** The human's one-shot approval for one confirmed send, relative to the project directory. */
export const MARKER = ".price-watch/confirmed";

/**
 * - `dry-run`: nothing may be sent (no --confirm, or every shop's kill switch is on).
 * - `refused`: --confirm without the marker.
 * - `confirmed`: the marker is consumed; a channel may send for the `live` shops.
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

export interface SendResult {
  mode: SendMode;
  /** The shops a channel may send for now: empty unless `confirmed`. */
  live: Shop[];
  /** What to tell the human, one line each. */
  lines: string[];
}

const NO_MARKER = `no confirmation marker: create ${MARKER} to approve this one send`;

/**
 * Decides whether a send may go out, and for which shops. A dry run, a refusal and a kill-switch
 * dry run leave the marker alone. A confirmed send deletes it before any channel runs, so a failed
 * send does not keep it: the human creates a new one to retry.
 */
export function guardedSend(options: SendOptions): SendResult {
  if (!options.confirm) {
    return { mode: "dry-run", live: [], lines: ["Dry run: nothing was sent. A real send needs --confirm."] };
  }
  const marker = join(options.projectDir, MARKER);
  if (!existsSync(marker)) return { mode: "refused", live: [], lines: [NO_MARKER] };

  const held = options.shops.filter(isDryRun);
  const live = options.shops.filter((shop) => !isDryRun(shop));
  const lines = held.map((shop) => `${shop.name}: dry_run is true in ${shopFile(shop)}; nothing was sent.`);
  if (live.length === 0) return { mode: "dry-run", live: [], lines };

  try {
    unlinkSync(marker); // one marker, one send
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { mode: "refused", live: [], lines: [NO_MARKER] };
    throw error;
  }
  return { mode: "confirmed", live, lines };
}
