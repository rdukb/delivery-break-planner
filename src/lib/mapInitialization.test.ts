import { afterEach, describe, expect, it, vi } from "vitest";
import maplibregl from "maplibre-gl";
import { createRouteMap } from "./mapInitialization";

vi.mock("maplibre-gl", () => ({
  default: { Map: vi.fn(), NavigationControl: vi.fn() },
}));

function setup(webgl: boolean) {
  const loseContext = vi.fn();
  const getContext = vi.fn(() => webgl ? { getExtension: () => ({ loseContext }) } : null);
  vi.stubGlobal("document", { createElement: () => ({ getContext }) });
  const container = { replaceChildren: vi.fn() } as unknown as HTMLElement;
  return { container, getContext, loseContext };
}

describe("map initialization", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("skips MapLibre when neither WebGL version is available", () => {
    const { container, getContext } = setup(false);
    expect(createRouteMap(container, "style")).toBeNull();
    expect(getContext.mock.calls).toEqual([["webgl2"], ["webgl"]]);
    expect(maplibregl.Map).not.toHaveBeenCalled();
  });

  it("drops a partial mount if the real canvas fails after a successful probe", () => {
    const { container, loseContext } = setup(true);
    vi.mocked(maplibregl.Map).mockImplementationOnce(function () {
      throw new Error("Failed to initialize WebGL");
    });
    expect(createRouteMap(container, "style")).toBeNull();
    expect(loseContext).toHaveBeenCalledOnce();
    expect(container.replaceChildren).toHaveBeenCalledOnce();
  });

  it("releases a constructed map if control setup fails", () => {
    const { container } = setup(true);
    const remove = vi.fn();
    vi.mocked(maplibregl.Map).mockImplementationOnce(function () {
      return {
        addControl() { throw new Error("Control initialization failed"); },
        remove,
      } as unknown as maplibregl.Map;
    });
    expect(createRouteMap(container, "style")).toBeNull();
    expect(remove).toHaveBeenCalledOnce();
  });
});
