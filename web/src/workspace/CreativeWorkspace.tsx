import type { SparkCreativeCanvasNode, SparkCreativeAssetDto, SparkCreativeOperationDto, SparkCreativeModelDto } from "@spark-canvas/contracts";
import type { CreativeMediaSource } from "./core/creativeMediaSource";
import type { SparkCreativeGenerationDraft } from "./core/creativeWorkspace";
import type { CreativeReferencePage } from "./components/CreativeGenerationForm";
export interface CreativeNodeData extends Record<string, unknown> {
  source: SparkCreativeCanvasNode;
  asset?: SparkCreativeAssetDto;
  operation?: SparkCreativeOperationDto;
  outputAsset?: SparkCreativeAssetDto;
  media?: CreativeMediaSource;
  posterMedia?: CreativeMediaSource;
  displayProgress: number;
  onMediaLoadFailure?: () => void;
  onMediaLoadSuccess?: (naturalWidth?: number, naturalHeight?: number) => void;
  onMediaRetry?: () => void;
  onAction?: (nodeId: string, action: "duplicate" | "front" | "delete") => void;
  onRename?: (nodeId: string, title: string) => void;
  favorite?: boolean;
  favoritePending?: boolean;
  onToggleFavorite?: (assetId: string) => void;
  onDownload?: (asset: SparkCreativeAssetDto) => void;
  downloadPhase?: "pending" | "success" | "error";
  downloadError?: string;
  onOpenMedia?: (nodeId: string) => void;
  /** `nodeId` is the card the action came from: duplicates share an operation. */
  onEditGeneration?: (operation: SparkCreativeOperationDto, nodeId?: string) => void;
  onCreateFromAsset?: (kind: "image" | "video", assetId: string) => void;
  onOpenAngles?: (mode: "angles" | "nine-grid", point: { x: number; y: number }) => void;
  onConnectFromAsset?: (assetId: string, point: { x: number; y: number }) => void;
  /** Derived from the current selection, not stored: this card is one of its sources. */
  isSourceOfSelection?: boolean;
  onLocateSources?: () => void;
  modelName?: string;
  aspectLabel?: string;
  labels: {
    asset: string;
    operation: string;
    failed: string;
    noPreview: string;
    download: string;
    duplicate: string;
    front: string;
    remove: string;
  };
}

export interface CreativeDraftNodeData extends Record<string, unknown> {
  source: SparkCreativeGenerationDraft;
  models: SparkCreativeModelDto[];
  brandKitName?: string;
  assets: SparkCreativeAssetDto[];
  uploading: number;
  onUpload: (draftId: string, files: FileList | File[]) => void;
  onImportUrl: (draftId: string, sourceUrl: string) => void;
  onUpdate: (
    draftId: string,
    patch: Partial<Pick<
      SparkCreativeGenerationDraft,
      "prompt" | "modelId" | "aspectRatio" | "referenceAssetIds" | "options" | "applyBrandKit" | "count" | "imageReferencesOnly"
    >>,
  ) => void;
  onSubmit: (draftId: string) => void;
  onCancelReview: (draftId: string) => void;
  onDismiss: (draftId: string) => void;
  onPickReference: (draftId: string, mark?: boolean) => void;
  loadReferenceAssets: CreativeReferencePage;
  /** Programmatic selections (a freshly created card) must not move the viewport. */
  focusComposer: boolean;
}


export function CreativeMedia(props: { asset?: SparkCreativeAssetDto; media?: CreativeMediaSource; posterMedia?: CreativeMediaSource; alt: string; canvas?: boolean; canvasSelected?: boolean; onCanvasActivate?: () => void; onLoadFailure?: () => void; onLoadSuccess?: (width?: number, height?: number) => void; onRetry?: () => void }) {
  const url = props.media?.phase === "ready" ? props.media.url : undefined;
  if (!url || !/^(https?:|blob:|data:(image|video|audio)\/)/i.test(url)) return <span>{props.alt}</span>;
  if (props.asset?.kind === "video") return <video src={url} controls onError={props.onLoadFailure} />;
  if (props.asset?.kind === "audio") return <audio src={url} controls onError={props.onLoadFailure} />;
  return <img src={url} alt={props.alt} onError={props.onLoadFailure} onLoad={event => props.onLoadSuccess?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />;
}
