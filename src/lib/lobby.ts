// Lobby videos: what parents watch on a loop after they join and before the host goes live.
// Paper: "5 · The live room" > L2 Lobby before it starts.
// Each session can set its own list in admin (room_state.lobby). Until then the defaults play.

export type LobbyItem = { title: string; url: string };

// No default videos: Alpha Sports footage must not say or show Texas Sports Academy (Alejandro's rule, Dec 9 2026),
// and the one Alpha School channel video found so far is TSA's. Until the team adds videos in admin, parents see the
// deck's own "Starting soon" slide with the countdown. Good fits: MacKenzie and Joe on Alpha's channels, the learning
// science team, parent and student testimonials, B-roll of training.
export const DEFAULT_LOBBY: LobbyItem[] = [];

const YT = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)[\w-]{11}/;
const FILE = /^https:\/\/[^\s]+\.(?:mp4|webm|mov|m4v)(?:\?[^\s]*)?$/i;

export function isLobbyUrl(url: string): boolean {
  return YT.test(url) || FILE.test(url);
}

// One video per line: "Title | link" or just the link. Returns the good lines and the ones it skipped.
export function parseLobby(text: string): { items: LobbyItem[]; skipped: string[] } {
  const items: LobbyItem[] = [];
  const skipped: string[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const bar = line.lastIndexOf("|");
    const url = (bar >= 0 ? line.slice(bar + 1) : line).trim();
    const title = (bar >= 0 ? line.slice(0, bar) : "").trim().slice(0, 80);
    if (!isLobbyUrl(url) || items.length >= 20) { skipped.push(line); continue; }
    items.push({ title, url });
  }
  return { items, skipped };
}

export function lobbyFor(roomState: any): LobbyItem[] {
  const l = roomState?.lobby;
  return Array.isArray(l) ? l.filter((x) => x && typeof x.url === "string" && isLobbyUrl(x.url)) : DEFAULT_LOBBY;
}
