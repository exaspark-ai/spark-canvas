import type { ReactNode } from "react";
import type { SparkCreativeAssetDto, SparkCreativeCanvasGroup, SparkCreativeOperationDto } from "@spark-canvas/contracts";
import type { CreativeNodeData, CreativeDraftNodeData } from "../CreativeWorkspace";
import type { DesignSceneState } from "../core/designScene";

/** The editor owns interaction; Creative remains the only owner of media and jobs. */
export interface CreativeCanvasBridge {
  canvasId?: string;
  title: string;
  designEnabled: boolean;
  navigation: ReactNode;
  media: CreativeNodeData[];
  drafts: CreativeDraftNodeData[];
  groups: SparkCreativeCanvasGroup[];
  assets: SparkCreativeAssetDto[];
  operations: SparkCreativeOperationDto[];
  savePhase: string;
  saveError?: string;
  pendingUi?: ReactNode;
  referencePicker?: { draftId: string; mark?: boolean };
  focusId?: string;
  focusRequest?: { requestId: string; objectId: string };
  createdPlacementIds?: string[];
  onReferencePick: (assetId: string, point?: { x: number; y: number }) => void;
  onCancelReference: () => void;
  /** Returns the accepted owner projection, including rejected/no-op batches. */
  onChanges: (changes: DesignSceneState["mediaChanges"]) => DesignSceneState["media"];
  onCreate: (kind: "image" | "video", position: { x: number; y: number }, page: string, referenceAssetId?: string) => string;
  onAddAsset: (assetId: string, position: { x: number; y: number }, page: string) => void;
  onUpload: (files: FileList | File[], position: { x: number; y: number }, page: string) => void;
  onImportUrl: (url: string, position: { x: number; y: number }, page: string) => void;
  onLibrary: () => void;
  onJobs: () => void;
  brandKitOpen: boolean;
  onBrandKit: () => void;
  onStoryboard: () => void;
  onGroupUpdate: (groupId: string, patch: Partial<Pick<SparkCreativeCanvasGroup, "title" | "color" | "kind" | "x" | "y" | "width" | "height">>) => void;
  onConnect: (assetId: string, draftId: string) => boolean;
  /** The old reference is removed only if its replacement is accepted. */
  onReconnect: (oldAssetId: string, oldDraftId: string, newAssetId: string, newDraftId: string) => boolean;
  onDisconnect: (assetId: string, draftId: string) => void;
  onFlush: () => Promise<boolean>;
}
