/**
 * The operations behind the MCP tools, one module per area under
 * `operations/`. They orchestrate @taflux/knowledge-store, the filesystem, git
 * and the derived index; the write rules live in the library.
 */
export {
  type NoteListing,
  listNotes,
  type SectionView,
  type NoteView,
  type SectionDerived,
  readNote,
  readSection,
  withPreviousBodies,
  derivedOf,
} from "./operations/notes.js";
export { type WriteResult, writeSection } from "./operations/write-section.js";
export { loadVocabulary, type ExtraWrite } from "./operations/write-path.js";
export {
  UNKNOWN_TYPE,
  type CreateSectionArgs,
  type TypeDecision,
  type ReviewFlag,
  type CreateSectionResult,
  type StalenessProposal,
  enumerateQuarantined,
  createSectionOp,
} from "./operations/create-section.js";
export {
  type SetStateArgs,
  type SetStateResult,
  confirmingPerson,
  getAccountabilityOp,
  setAccountabilityOp,
  confirmSectionOp,
  freeSectionOp,
  requestReviewOp,
  OUTSIDE_WRITE_PATH,
  type AdoptResult,
  adoptUnaddressedSectionsOp,
  setSectionStateOp,
} from "./operations/section-state.js";
export {
  type FileDefaultsResult,
  setFileDefaultsOp,
} from "./operations/file-defaults.js";
export {
  setNoteTitleOp,
  type NoteTitleResult,
} from "./operations/note-title.js";
export {
  type DeleteResult,
  deleteSectionOp,
} from "./operations/delete-section.js";
export {
  searchKnowledgeOp,
  buildEmbedder,
  configuredVectorTuning,
  rerankSettingsFor,
  type VectorTuning,
  loadTrustSpaces,
  type ClassifyResult,
  classifyOp,
} from "./operations/search-index.js";
export { VocabularyDecisionRequired } from "./operations/type-decision.js";
export {
  proposeVocabularyTermOp,
  type AddVocabularyTermResult,
  addVocabularyTermOp,
  type VocabularyTermView,
  type ListVocabularyResult,
  listVocabularyOp,
  type UsageSite,
  type MergeTermsResult,
  mergeVocabularyTermsOp,
  type RemoveTermResult,
  removeVocabularyTermOp,
  type RenameTermResult,
  renameVocabularyTermOp,
  type DescribeTermResult,
  describeVocabularyTermOp,
} from "./operations/vocabulary.js";
export {
  type PromoteHeadingResult,
  promoteHeadingsOp,
} from "./operations/promote-heading.js";
export {
  setHeadingOp,
  type SetHeadingResult,
  type HeadingParentChange,
} from "./operations/set-heading.js";
export {
  type RelationWriteResult,
  setRelationOp,
  setRelationNoteOp,
  deleteRelationOp,
  settleRelationOp,
  type RelationView,
  type RelationsView,
  listRelationsOp,
  pendingRelationsOp,
} from "./operations/relations.js";
export {
  listEdgeProposalsOp,
  EDGE_PROPOSALS_MAX,
  type EdgeProposal,
  type EdgeProposalsResult,
} from "./operations/edge-proposals.js";
export {
  resolveContradictionOp,
  openContradictions,
  type ResolveOutcome,
  type ResolveResult,
  type OpenContradiction,
} from "./operations/contradictions.js";
export { type ImportResult, importNoteOp } from "./operations/import-note.js";
export {
  type ResetResult,
  resetKnowledgeOp,
} from "./operations/reset-knowledge.js";
export {
  type BundleNode,
  type BundleCheckShown,
  type ListBundlesResult,
  listBundlesOp,
  type CreateBundleResult,
  createBundleOp,
  createMyAreaOp,
  areaOf,
  areaFolderOf,
  AREAS_DIR,
  type MyAreaResult,
  listUnusedAreasOp,
  type UnusedArea,
  type UnusedAreasResult,
  setBundleRolesOp,
  assertRolesSound,
  type SetBundleRolesResult,
  type RebuildDerivedResult,
  rebuildDerivedOp,
} from "./operations/bundles.js";
export {
  inboxPathFor,
  inboxRoot,
  isInboxFile,
  resolvePlacement,
  type FileNoteResult,
  fileNoteOp,
} from "./operations/inbox.js";
export {
  type SupersedeResult,
  type SupersedeMode,
  supersedeNoteOp,
} from "./operations/supersede-note.js";
export {
  type ReviewItem,
  type ReviewQueueResult,
  listReviewQueueOp,
} from "./operations/review-queue.js";
export {
  type QuarantineItem,
  type QuarantineListResult,
  listQuarantineOp,
} from "./operations/quarantine-list.js";
export {
  type BrokenReference,
  type ResolveReferrersResult,
  resolveReferrersOp,
} from "./operations/referrers.js";
