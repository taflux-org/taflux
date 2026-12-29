/**
 * The operations behind the MCP tools, one module per area under
 * `operations/`. They orchestrate @taflux/knowledge-store, the filesystem, git
 * and the derived index; the write rules live in the library.
 */

export {
  AREAS_DIR,
  areaFolderOf,
  areaOf,
  assertRolesSound,
  type BundleCheckShown,
  type BundleNode,
  type CreateBundleResult,
  createBundleOp,
  createMyAreaOp,
  type ListBundlesResult,
  listBundlesOp,
  listUnusedAreasOp,
  type MyAreaResult,
  type RebuildDerivedResult,
  rebuildDerivedOp,
  type SetBundleRolesResult,
  setBundleRolesOp,
  type UnusedArea,
  type UnusedAreasResult,
} from "./operations/bundles.js";
export {
  type OpenContradiction,
  openContradictions,
  type ResolveOutcome,
  type ResolveResult,
  resolveContradictionOp,
} from "./operations/contradictions.js";
export {
  type CreateSectionArgs,
  type CreateSectionResult,
  createSectionOp,
  enumerateQuarantined,
  type ReviewFlag,
  type StalenessProposal,
  type TypeDecision,
  UNKNOWN_TYPE,
} from "./operations/create-section.js";
export {
  type DeleteResult,
  deleteSectionOp,
} from "./operations/delete-section.js";
export {
  EDGE_PROPOSALS_MAX,
  type EdgeProposal,
  type EdgeProposalsResult,
  listEdgeProposalsOp,
} from "./operations/edge-proposals.js";
export {
  type FileDefaultsResult,
  setFileDefaultsOp,
} from "./operations/file-defaults.js";
export { type ImportResult, importNoteOp } from "./operations/import-note.js";
export {
  type FileNoteResult,
  fileNoteOp,
  inboxPathFor,
  inboxRoot,
  isInboxFile,
  resolvePlacement,
} from "./operations/inbox.js";
export { assertEmbedderAllowed, externalEmbedderRefusal, isOwnNetwork } from "./operations/model-access.js";
export {
  type NoteTitleResult,
  setNoteTitleOp,
} from "./operations/note-title.js";
export {
  derivedOf,
  listNotes,
  type NoteListing,
  type NoteView,
  readNote,
  readSection,
  type SectionDerived,
  type SectionView,
  withPreviousBodies,
} from "./operations/notes.js";
export {
  type PromoteHeadingResult,
  promoteHeadingsOp,
} from "./operations/promote-heading.js";
export {
  listQuarantineOp,
  type QuarantineItem,
  type QuarantineListResult,
} from "./operations/quarantine-list.js";
export {
  type BrokenReference,
  type ResolveReferrersResult,
  resolveReferrersOp,
} from "./operations/referrers.js";
export {
  deleteRelationOp,
  listRelationsOp,
  pendingRelationsOp,
  type RelationsView,
  type RelationView,
  type RelationWriteResult,
  setRelationNoteOp,
  setRelationOp,
  settleRelationOp,
} from "./operations/relations.js";
export {
  type ResetResult,
  resetKnowledgeOp,
} from "./operations/reset-knowledge.js";
export {
  listReviewQueueOp,
  type ReviewItem,
  type ReviewQueueResult,
} from "./operations/review-queue.js";
export {
  buildEmbedder,
  type ClassifyResult,
  classifyOp,
  configuredVectorTuning,
  loadTrustSpaces,
  rerankSettingsFor,
  searchKnowledgeOp,
  type VectorTuning,
} from "./operations/search-index.js";
export {
  type AdoptResult,
  adoptUnaddressedSectionsOp,
  confirmingPerson,
  confirmSectionOp,
  freeSectionOp,
  getAccountabilityOp,
  OUTSIDE_WRITE_PATH,
  requestReviewOp,
  type SetStateArgs,
  type SetStateResult,
  setAccountabilityOp,
  setSectionStateOp,
} from "./operations/section-state.js";
export {
  type HeadingParentChange,
  type SetHeadingResult,
  setHeadingOp,
} from "./operations/set-heading.js";
export {
  type SupersedeMode,
  type SupersedeResult,
  supersedeNoteOp,
} from "./operations/supersede-note.js";
export { VocabularyDecisionRequired } from "./operations/type-decision.js";
export {
  type AddVocabularyTermResult,
  addVocabularyTermOp,
  type DescribeTermResult,
  describeVocabularyTermOp,
  type ListVocabularyResult,
  listVocabularyOp,
  type MergeTermsResult,
  mergeVocabularyTermsOp,
  proposeVocabularyTermOp,
  type RemoveTermResult,
  type RenameTermResult,
  removeVocabularyTermOp,
  renameVocabularyTermOp,
  type UsageSite,
  type VocabularyTermView,
} from "./operations/vocabulary.js";
export { type ExtraWrite, loadVocabulary } from "./operations/write-path.js";
export { type WriteResult, writeSection } from "./operations/write-section.js";
