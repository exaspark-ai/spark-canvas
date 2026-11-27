import { createDesignUpdateMonitor } from "../workspace/core/designUpdateMonitor";
import { jsonRequest } from "./spark";

export const designUpdates = createDesignUpdateMonitor(signal => jsonRequest("/api/events", { signal }));
