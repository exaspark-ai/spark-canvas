import type { SparkDesignCanvasSummary } from "./design-canvas.js";
/** Design documents remain source files; this is their rebuildable workspace projection. */
export interface SparkDesignScreen { id: string; title: string; path: string; viewport?: { width: number; height: number }; requirements?: string[] }
export interface SparkDesignProduct { documentPath: "PRODUCT.md"; source: string; screens: SparkDesignScreen[]; flows: { id: string; from: string; to: string; action: string }[]; requirements: { id: string; title: string; scope: string }[] }
export interface SparkDesignProposal { id: string; sourceArtifactId: string; commitSha: string; screens: SparkDesignScreen[]; createdAt: string }
export interface SparkDesignAcceptance { id: string; proposalId: string; sessionId: string; status: "pending" | "queued" | "failed"; message?: string }
export interface SparkDesignWorkflowChoice { requestId: string; sessionId: string; toolCallId: string; goal: "design" | "build" }
export interface SparkDesignSession { workflowChoiceRequired?: boolean; workflowChoice?: SparkDesignWorkflowChoice; preparation?: {sessionId: string; turnId: string}; canvasId?: string; environmentId: string; goal: "design" | "build"; status: "draft" | "preparing" | "ready" | "accepted" | "failed"; revision: number; proposal?: SparkDesignProposal; acceptance?: SparkDesignAcceptance; message?: string }
export type SparkDesignPreparationWaitReason = "agent_turn_active" | "mcp_tool_active" | "workspace_drain_unconfirmed" | "terminal_open" | "workspace_process_active";
export interface SparkDesignProjection { environmentId: string; generation: number; design?: { documentPath: "DESIGN.md"; source: string }; product?: SparkDesignProduct; canvas?: SparkDesignCanvasSummary; diagnostics: { path: string; message: string }[]; session: SparkDesignSession; preparationWait?: { reason: SparkDesignPreparationWaitReason; message: string } }

export interface SparkDesignContinuation { acceptance: SparkDesignAcceptance; proposal: SparkDesignProposal }

import { z } from "zod/v4";
const optionalMessage = z.string().nullish().transform((value) => value ?? undefined);
export const SparkDesignScreenSchema = z.object({
  id: z.string(), title: z.string(), path: z.string(),
  viewport: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
  requirements: z.array(z.string()).optional(),
});
export const SparkDesignProposalSchema = z.object({
  id: z.string().uuid(), sourceArtifactId: z.string().uuid(), commitSha: z.string(),
  screens: z.array(SparkDesignScreenSchema), createdAt: z.string(),
});
export const SparkDesignAcceptanceSchema = z.object({
  id: z.string().uuid(), proposalId: z.string().uuid(), sessionId: z.string(),
  status: z.enum(["pending", "queued", "failed"]), message: optionalMessage,
});
export const SparkDesignSessionSchema = z.object({
  environmentId: z.string().uuid(), canvasId: z.string().uuid().optional(),
  workflowChoiceRequired: z.boolean().optional(),
  workflowChoice: z.object({ requestId: z.string().uuid(), sessionId: z.string(), toolCallId: z.string(), goal: z.enum(["design", "build"]) }).optional(),
  goal: z.enum(["design", "build"]), status: z.enum(["draft", "preparing", "ready", "accepted", "failed"]),
  revision: z.number().int().nonnegative(), message: optionalMessage,
  preparation: z.object({ sessionId: z.string(), turnId: z.string() }).optional(),
  proposal: SparkDesignProposalSchema.optional(), acceptance: SparkDesignAcceptanceSchema.optional(),
});
export const SparkDesignContinuationSchema = z.object({ acceptance: SparkDesignAcceptanceSchema, proposal: SparkDesignProposalSchema });
