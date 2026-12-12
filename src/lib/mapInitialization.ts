import maplibregl from "maplibre-gl";

export function createRouteMap(container: HTMLElement, style: string) {
  let map: maplibregl.Map | undefined;
  try {
    // MapLibre attaches listeners before checking WebGL. Avoid a partial
    // mount when the browser cannot provide either supported context.
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    if (!gl) return null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();

    map = new maplibregl.Map({
      container,
      style,
      center: [-121.9545, 37.308],
      zoom: 13.2,
      attributionControl: { compact: true },
    });
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-right"
    );
    return map;
  } catch {
    // A failed constructor may leave canvas nodes without returning a Map.
    // The caller also unmounts this container, including its event listeners.
    map?.remove();
    container.replaceChildren();
    return null;
  }
}
