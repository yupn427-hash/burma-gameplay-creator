// Build-time app version from package.json. Workers Builds auto-deploy does
// not set APP_VERSION, so /health falls back to this bundled constant.
import packageJson from "../../package.json";

export const APP_VERSION_FALLBACK: string = packageJson.version;
