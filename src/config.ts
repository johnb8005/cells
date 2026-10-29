// Base path detection for static deployments
// The app may be deployed at a subdirectory (e.g., /cells/)

function detectBasePath(): string {
  // Check if we're in a browser environment
  if (typeof window === "undefined") {
    return "/";
  }

  // Get the pathname and detect if we're in a subdirectory
  const pathname = window.location.pathname;

  // If the path starts with /desk/, use that as base (production deployment)
  if (pathname.startsWith("/desk/") || pathname === "/desk") {
    return "/desk/";
  }

  // Default to root for local development
  return "/";
}

export const BASE_PATH = detectBasePath();

// Helper to get asset URLs with the correct base path
export function assetPath(path: string): string {
  // Remove leading slash from path if present
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;

  // WASM files are always served from root
  if (cleanPath.endsWith(".wasm")) {
    return `/${cleanPath}`;
  }

  return `${BASE_PATH}${cleanPath}`;
}
