import { registerExportTool } from "./export.js";
import { registerRenderTool } from "./render.js";
import { registerUndoTool } from "./undo.js";
import { registerPlanTool } from "./plan.js";
import { registerShotDetailsTools } from "./shot-details.js";
import { registerSearchTool } from "./search.js";
import { registerSetupTool } from "./setup.js";
import { registerTagTool } from "./tag.js";
import { FfmpegEngine } from "../ffmpeg/engine.js";
import type { MediaEngine } from "../media/media-engine.js";
import { ToolRegistry } from "../tools/registry.js";
import { registerDoctorTool } from "./doctor.js";
import { registerIndexTool } from "./index.js";
import { registerInitTool } from "./init.js";
import { registerTrimTool } from "./trim.js";
import { registerConcatTool } from "./concat.js";

export function createToolRegistry(
  engine: MediaEngine = new FfmpegEngine(),
): ToolRegistry {
  const registry = new ToolRegistry();
  registerDoctorTool(registry, engine);
  registerInitTool(registry, engine);
  registerTrimTool(registry, engine);
  registerConcatTool(registry, engine);
  registerIndexTool(registry);
  registerSetupTool(registry);
  registerTagTool(registry);
  registerSearchTool(registry);
  registerShotDetailsTools(registry);
  registerPlanTool(registry);
  registerUndoTool(registry);
  registerRenderTool(registry,engine);
  registerExportTool(registry);
  return registry;
}
