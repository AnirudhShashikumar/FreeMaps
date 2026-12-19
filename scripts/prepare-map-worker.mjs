import { copyFile, mkdir } from "node:fs/promises";

const worker = "maplibre-gl-worker.mjs";
const directory = new URL("../public/maplibre/", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(
  new URL(import.meta.resolve(`maplibre-gl/dist/${worker}`)),
  new URL(worker, directory),
);
