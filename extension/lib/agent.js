// Changes asked by an AI agent through the NetsuNest MCP server. The server cannot reach
// chrome.storage, so it drops one JSON file per change in `.netsunest-agent/ops/` inside the
// folder on disk; the sync reads them, and the service worker applies them here.

import { ensureFolderPath, touch } from "./store.js";

export const OPS_DIR = [".netsunest-agent", "ops"];

function normalizePath(path) {
  return String(path).split("/").map((p) => p.replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean).join(" / ");
}

function fullPath(state, folder) {
  const parent = folder.parentId && state.folders[folder.parentId];
  return normalizePath(parent ? `${parent.name} / ${folder.name}` : folder.name);
}

// An agent may file into the user's existing folders. A folder it invents goes to Suggestions.
function folderIdFor(state, path) {
  const wanted = normalizePath(path);
  const mine = Object.values(state.folders).find((f) => !f.auto && fullPath(state, f) === wanted);
  if (mine) return mine.id;
  return ensureFolderPath(state, path, { auto: true });
}

export function applyAgentOp(state, op) {
  // Folders the user asked the agent to make are the user's own, not suggestions.
  if (op?.op === "folders") {
    for (const path of op.paths ?? []) ensureFolderPath(state, path);
    return null;
  }
  if (op?.op !== "file") return `unknown op: ${op?.op}`;
  const tweet = state.tweets[op.tweetId];
  if (!tweet) return `unknown tweet: ${op.tweetId}`;
  const ids = (op.folders ?? []).map((path) => folderIdFor(state, path)).filter(Boolean);
  tweet.folderIds = op.mode === "add" ? [...new Set([...tweet.folderIds, ...ids])] : [...new Set(ids)];
  tweet.sortedBy = "agent";
  touch(tweet);
  return null;
}
