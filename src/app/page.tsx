import React from "react";
import { loadAllRouteCaches } from "@/lib/routeCache";
import { BreakPlannerWorkspace } from "@/components/BreakPlannerWorkspace";

export default function HomePage() {
  const presets = loadAllRouteCaches();

  return (
    <BreakPlannerWorkspace
      presets={presets}
      defaultPresetId="campbell-4-deliveries"
    />
  );
}
