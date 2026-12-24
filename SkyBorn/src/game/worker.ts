import { generateTile, type TileRequest } from "./tileGen";
import { makeCloudNoise, makeNoise2D, makeWaterNormals } from "./texgen";

export type WorkerRequest = TileRequest | { type: "textures" };

const post = (msg: unknown, transfer: Transferable[]) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === "tile") {
    const data = generateTile(msg);
    post(data, [
      data.positions.buffer,
      data.normals.buffer,
      data.biome.buffer,
      data.light.buffer,
      data.maple.buffer,
      data.pine.buffer,
      data.snowPine.buffer,
      data.bush.buffer,
      data.rock.buffer,
      data.grass.buffer,
    ] as ArrayBuffer[]);
  } else {
    const noise2d = makeNoise2D(512);
    const water = makeWaterNormals(256);
    const cloud = makeCloudNoise(64);
    post({ type: "textures", noise2d, water, cloud }, [noise2d.buffer, water.buffer, cloud.buffer] as ArrayBuffer[]);
  }
};
