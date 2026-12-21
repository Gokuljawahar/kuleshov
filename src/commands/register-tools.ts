import { FfmpegEngine } from "../ffmpeg/engine.js";
import type { MediaEngine } from "../media/media-engine.js";
import { ToolRegistry } from "../tools/registry.js";
import { registerDoctorTool } from "./doctor.js";
import { registerInitTool } from "./init.js";
import { registerTrimTool } from "./trim.js";

export function createToolRegistry(
  engine: MediaEngine = new FfmpegEngine(),
): ToolRegistry {
  const registry = new ToolRegistry();
  registerDoctorTool(registry, engine);
  registerInitTool(registry, engine);
  registerTrimTool(registry, engine);
  return registry;
}
