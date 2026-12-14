/**
 * LiveKit (live video). Same SDK TSA's Daily Call app uses (apps/server/src/lib/livekit.ts in tsa-homepage).
 *
 *  - Host and co-host: publish camera, mic and screen share (the slides), admin the room.
 *  - Parents: subscribe only. They can't publish audio, video or data; chat and questions go
 *    through our API (stored, moderated) and are broadcast back with sendData.
 *  - Recording: room composite egress to an S3-compatible bucket (phase 3).
 */
import {
  AccessToken,
  TrackSource,
  DataPacket_Kind,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  S3Upload,
  WebhookReceiver,
} from "livekit-server-sdk";
import { env } from "./env";

const httpUrl = () => env.livekitUrl().replace(/^wss:/, "https:").replace(/^ws:/, "http:");

export async function hostToken(room: string, identity: string, name: string) {
  const at = new AccessToken(env.livekitKey(), env.livekitSecret(), { identity, name, ttl: "4h" });
  at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true });
  return at.toJwt();
}

export async function viewerToken(room: string, registrationId: string, firstName: string) {
  const at = new AccessToken(env.livekitKey(), env.livekitSecret(), {
    identity: `reg_${registrationId}`, // ties LiveKit webhooks back to the registration
    name: firstName || "Parent",
    ttl: "3h",
  });
  at.addGrant({ room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false });
  return at.toJwt();
}

let _rooms: RoomServiceClient | null = null;
const rooms = () => (_rooms ??= new RoomServiceClient(httpUrl(), env.livekitKey(), env.livekitSecret()));

/** Push a chat line, answer, slide change or CTA to everyone in the room. */
export async function broadcast(room: string, topic: "chat" | "answer" | "slide" | "cta" | "status" | "sync" | "react", data: unknown) {
  if (!env.livekitReady()) return; // no video configured yet: pages fall back to polling
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  await rooms().sendData(room, bytes, DataPacket_Kind.RELIABLE, { topic });
}

/** The moderator's view: subscribes and sends nothing (questions go through the API). */
export async function modToken(room: string) {
  const at = new AccessToken(env.livekitKey(), env.livekitSecret(), { identity: "mod", name: "Moderator", ttl: "4h" });
  at.addGrant({ room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false });
  return at.toJwt();
}

/** A parent the host invited on stage: mic only, never camera or screen. Off again when they leave the stage. */
export async function setCanSpeak(room: string, registrationId: string, on: boolean) {
  if (!env.livekitReady()) return;
  await rooms().updateParticipant(room, `reg_${registrationId}`, undefined, {
    canSubscribe: true,
    canPublish: on,
    canPublishData: false,
    canPublishSources: on ? [TrackSource.MICROPHONE] : [],
  });
}

/** Hard-mute a parent's mic from the host side. */
export async function muteParent(room: string, registrationId: string) {
  if (!env.livekitReady()) return;
  const p = await rooms().getParticipant(room, `reg_${registrationId}`);
  for (const t of p.tracks) await rooms().mutePublishedTrack(room, p.identity, t.sid, true);
}

export async function removeParent(room: string, registrationId: string) {
  if (!env.livekitReady()) return;
  await rooms().removeParticipant(room, `reg_${registrationId}`);
}

/** Phase 3: record the room (host video + screen share, composited) to an S3-compatible bucket. */
export async function startRecording(room: string, sessionId: string) {
  const need = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`Missing ${k} for recording`);
    return v;
  };
  const egress = new EgressClient(httpUrl(), env.livekitKey(), env.livekitSecret());
  const output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: `open-house/${sessionId}/{time}.mp4`,
    output: {
      case: "s3",
      value: new S3Upload({
        accessKey: need("REC_S3_ACCESS_KEY"),
        secret: need("REC_S3_SECRET"),
        bucket: need("REC_S3_BUCKET"),
        region: process.env.REC_S3_REGION ?? "auto",
        endpoint: process.env.REC_S3_ENDPOINT ?? "", // set for Cloudflare R2
        forcePathStyle: !!process.env.REC_S3_ENDPOINT,
      }),
    },
  });
  const info = await egress.startRoomCompositeEgress(room, output, { layout: "speaker" });
  return info.egressId;
}

export async function stopRecording(egressId: string) {
  const egress = new EgressClient(httpUrl(), env.livekitKey(), env.livekitSecret());
  await egress.stopEgress(egressId);
}

export function webhookReceiver() {
  return new WebhookReceiver(env.livekitKey(), env.livekitSecret());
}
