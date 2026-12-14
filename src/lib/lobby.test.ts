import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOBBY, lobbyFor, parseLobby } from "./lobby.ts";

test("parseLobby keeps YouTube and video-file links, with or without a title", () => {
  const { items, skipped } = parseLobby(
    [
      "Students training | https://cdn.example.com/broll/training.mp4",
      "https://youtu.be/mJeF2lyv_OM",
      "Parent story | https://www.youtube.com/watch?v=dGoAVlpWy5A&t=10",
      "",
      "Not a video | https://example.com/page",
      "http://insecure.example.com/a.mp4",
    ].join("\n"),
  );
  assert.deepEqual(items, [
    { title: "Students training", url: "https://cdn.example.com/broll/training.mp4" },
    { title: "", url: "https://youtu.be/mJeF2lyv_OM" },
    { title: "Parent story", url: "https://www.youtube.com/watch?v=dGoAVlpWy5A&t=10" },
  ]);
  assert.equal(skipped.length, 2);
});

test("parseLobby caps the list at 20", () => {
  const text = Array.from({ length: 25 }, (_, i) => `Clip ${i} | https://cdn.example.com/${i}.mp4`).join("\n");
  assert.equal(parseLobby(text).items.length, 20);
});

test("lobbyFor uses the defaults until a session sets its own list, and an empty list means no videos", () => {
  assert.deepEqual(lobbyFor(null), DEFAULT_LOBBY);
  assert.equal(DEFAULT_LOBBY.length, 0); // no TSA footage by default
  assert.deepEqual(lobbyFor({}), DEFAULT_LOBBY);
  assert.deepEqual(lobbyFor({ lobby: [] }), []);
  assert.deepEqual(lobbyFor({ lobby: [{ title: "x", url: "https://example.com/page" }] }), []);
});

test("parseLobby skips anything titled or named Texas Sports Academy", () => {
  const { items, skipped } = parseLobby(["Why families choose Texas Sports Academy | https://youtu.be/mJeF2lyv_OM", "Training | https://cdn.example.com/tsa-broll.mp4", "Students training | https://cdn.example.com/broll.mp4"].join("\n"));
  assert.equal(items.length, 1);
  assert.equal(skipped.length, 2); // the titled one, and the file named tsa-broll
});
