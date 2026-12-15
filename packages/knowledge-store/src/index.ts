/**
 * Public API of @taflux/knowledge-store. The MCP server and the editor both
 * import from here, so the write rules exist only once.
 */

export type {
  Classification,
  Validity,
  Retention,
  Trust,
  OkfTier,
  Tier,
  Curation,
  SectionState,
  NoteDefaults,
  NoteState,
  SourceEntry,
  SourceTaflux,
  Generated,
  VerifiedEntry,
  SectionLastChange,
  Reopened,
  ReopenReason,
  Quarantine,
  Edge,
  EdgeState,
  EdgeApproval,
  ApprovalStamp,
  RejectionStamp,
  RejectedEdge,
  AiReview,
  Frame,
  FileFold,
  FileVerified,
  Section,
  ParsedDocument,
  GitAuthor,
  Actor,
  TypeVocabularyEntry,
  TermVocabularyEntry,
  RelationRole,
  RuleScope,
  Vocabulary,
  VocabularyKind,
  SectionOrigin,
  ProposedChange,
  ProposableKey,
} from "./types.js";

export type { FileSystemPort, GitPort, LastChange } from "./ports.js";
export {
  TafluxError,
  SectionNotFoundError,
  WriteRuleError,
  ReferenceError_,
  SplitPointError,
  HeadingInBodyError,
  UnaddressedSectionsError,
  SectionChangedError,
  NoteTitleChangedError,
  NoteChangedError,
} from "./ports.js";

export {
  parseDocument,
  normalizeIds,
  serializeDocument,
  listSections,
  addressableView,
  unaddressedSections,
  assertAllAddressed,
  getSection,
  sectionExists,
  replaceSectionBody,
  insertSection,
  removeSection,
  splitSectionBody,
  findHeadingsInBody,
  assertNoHeadingInBody,
  sameSectionText,
  sectionFingerprint,
  noteFingerprint,
  promoteHeadings,
  isSectionId,
  STRINGIFY_OPTIONS,
  setHeading,
  type HeadingLevelChange,
  type BodyHeading,
  type PromotedSection,
} from "./markdown.js";

export {
  STRUCTURAL_RELATIONS,
  isStructuralRelation,
  isDerivedRelation,
  formatRef,
  formatTo,
  parseRef,
  refOfEdge,
  refKey,
  isBundleRef,
  findEdge,
  addEdge,
  removeEdge,
  setEdgeNote,
  normalizeEdgeNote,
  isEdgeNote,
  EDGE_NOTE_MAX,
  pendingEdges,
  settleEdge,
  settleEdgesOnReview,
  deriveStructuralEdges,
  extractMentions,
  edgesOfSection,
  linkHref,
  rewriteLinks,
  type Ref,
  type ResolvedEdge,
  type StructuralRelation,
} from "./relations.js";

export {
  getSectionState,
  upsertSectionState,
  withSections,
  ownerOf,
  emptyNoteState,
} from "./note-state.js";

export {
  PROFILE,
  FILE_KEYS,
  SECTION_KEYS,
  TAFLUX_KEYS,
  serializeHeader,
  readHeader,
  headerOf,
  noteStateOf,
  withHeader,
  rawHeaderText,
  canonicalHeaderMismatch,
  type NoteHeader,
} from "./header.js";

export {
  bodyHash,
  anchorHash,
  isHumanActor,
  isProcessActor,
  addInterval,
  reviewIntervalOf,
  deriveSection,
  deriveSectionOf,
  trustAdmitsCloud,
  sectionAdmittedTo,
  bodiesOf,
  foldNote,
  maxClassification,
  composeHeader,
  orderLikeHeadings,
  type SectionDerivation,
} from "./derive.js";

export {
  compactVerified,
  compactSectionVerified,
  compactNoteVerified,
  NEWEST_HUMAN_KEPT,
} from "./verified-compaction.js";

export {
  confirmSection,
  leaveQuarantine,
  appendProcessVerification,
  reopenSection,
  selectDue,
  type ConfirmOptions,
  type DueSection,
  type DueBundle,
} from "./lifecycle.js";

export {
  now,
  nowIso,
  isoSeconds,
  randomSalt,
  setDeterministicRuntime,
  setClock,
  resetRuntime,
} from "./runtime.js";

export {
  assertCreateInvariants,
  assertActorMayWriteBody,
  assertNoForbiddenAgentTransition,
  assertSupersededRefExists,
  findIncomingReferences,
} from "./guards.js";

export {
  assertStateTransition,
  applyStateChange,
  proposeClassificationRaise,
  SERVER_ONLY_KEYS,
  type StateChangeOptions,
} from "./transitions.js";

export {
  parseVocabulary,
  defaultTierForType,
  defaultReviewIntervalForType,
  curationCapForType,
  isReservedType,
  termsOf,
  describeTerm,
  synonymsOf,
  canonicalizeTerm,
  isKnownTerm,
  embeddableText,
  addTermToVocabularyMarkdown,
  removeTermFromVocabularyMarkdown,
  setTermDescriptionInVocabularyMarkdown,
  setTermFieldInVocabularyMarkdown,
  vocabularyEntry,
  relationRoleClaims,
  termForRole,
  relationRole,
  relationNames,
  type RelationName,
  CONTRADICTION_SYNONYM,
  type AddTermArgs,
  type VocabularyEntryView,
} from "./vocabulary.js";

export {
  proposeTerm,
  cosineSimilarity,
  trigramSimilarity,
  NEAR_MISS_THRESHOLD,
  type TermProposal,
  type TermNeighbour,
  type ProposeTermOptions,
} from "./vocab-proposal.js";

export { deleteSection, splitSection } from "./section-ops.js";

export {
  runCommitGate,
  assertOkfMinimum,
  assertDomainVocabulary,
  assertSectionStructure,
  assertSectionTypes,
  assertRelationVocabulary,
  assertFileInBundle,
  assertOkfIndexConformance,
  assertProfileSchema,
  assertNoSidecars,
  assertCanonicalHeader,
  assertDerivedMatch,
  assertAuthorship,
  isKnowledgePath,
  type Authorship,
  type GateOptions,
  PLACEHOLDER_TYPE,
  bundleScopeOf,
  isIndexPath,
  isReservedOkfPath,
  isViewPath,
  isSchemaPath,
} from "./gate.js";

export type {
  IndexPort,
  IndexEntry,
  QueryMode,
  QueryOptions,
  QueryHit,
  QueryResult,
  TocEntry,
  EmbedderPort,
  EmbedKind,
  RerankerPort,
  EdgeEntry,
  EdgeHit,
  SectionLocation,
  ClassifyInput,
  ClassifyMatch,
  WithheldCount,
  OmissionSubject,
  MeaningArms,
  MeaningArmsOptions,
} from "./index-port.js";
// The type only: the sealing function stays inside this library.
export type { ReadableBundles } from "./readable-bundles.js";

export {
  CLASSIFICATION_ORDER,
  TOP_CLASSIFICATION,
  classificationRank,
  isClassification,
} from "./classification.js";

export {
  DEFAULT_SPACE_NAME,
  TRUST_SPACES_PATH,
  isFilteringSpace,
  spaceAdmitsEgress,
  parseDisclosure,
  parseRerankerConsent,
  cloudAccessOf,
  spaceAllowsExternalReranker,
  spaceAdmits,
  isClassificationConfirmed,
  admissionInputFor,
  effectiveClassification,
  hasPendingClassificationProposal,
  mostClosedSpace,
  mostOpenSpace,
  resolveTrustSpace,
  hasTrustSpace,
  spaceForClassification,
  modelDisclosureFor,
  defaultTrustSpacePolicy,
  parseTrustSpaces,
  serializeTrustSpaces,
  type TrustSpace,
  type TrustSpacePolicy,
  type ModelDisclosure,
  type RerankerConsent,
  type CloudAccess,
  type AdmissionInput,
} from "./trust-spaces.js";

export { createFile, noteTitleFor, NOTE_TITLE_MAX } from "./create-file.js";

export {
  planImport,
  importedSectionState,
  importProvenance,
  IMPORT_FALLBACK_TYPE,
  type ImportOptions,
  type ImportPlan,
} from "./import.js";

export {
  MANIFEST_FILENAME,
  BUNDLE_INDEX_FILENAME,
  OKF_VERSION,
  INBOX_BUNDLE,
  EVERYONE,
  KNOWN_PRINCIPALS,
  BundleMap,
  RoleRegistry,
  isBundleId,
  newBundleId,
  parseManifest,
  serializeManifest,
  manifestPathFor,
  bundleIndexPathFor,
  normalizeBundlePath,
  dirOf,
  enclosingDirs,
  isWithinPath,
  bundlePathOf,
  assertReadersDeclared,
  assertActor,
  repoScopeWarnings,
  bundleTreeProblems,
  bundleTreeFindings,
  assertBundleTreeSound,
  repoRootBundleWarning,
  BUNDLES_DIR,
  readableBundlesFor,
  bundlesOfInternalRun,
  personForActor,
  personMayRead,
  personEntry,
  isPersonEntry,
  PERSON_PREFIX,
  personHasGroupIn,
  type BundleRole,
  type Person,
  type BundleManifest,
  type BundleInfo,
  type Principal,
} from "./bundles.js";
export {
  NAME_MAX,
  isAllowedName,
  isAllowedFileName,
  suggestName,
  suggestFileName,
} from "./names.js";

export {
  ERROR_REASONS,
  TREE_FINDING_REASONS,
  REVIEW_REASONS,
  OPERATIONAL_NOTICES,
  type OperationalNoticeReason,
  type OperationalNoticeSeverity,
  type ErrorReason,
  type ErrorDetail,
  type TreeFindingReason,
  type TreeFinding,
  type ReviewReason,
} from "./reasons.js";

export {
  REPO_CONFIG_PATH,
  parseRepoConfig,
  serializeRepoConfig,
  QUARANTINE_EXPIRY_DAYS_DEFAULT,
  QUARANTINE_QUOTA_PER_CLIENT_DEFAULT,
  GIT_AUTHOR_MODES,
  AUDIT_PERSON_MODES,
  GIT_AUTHOR_DEFAULT,
  AUDIT_PERSON_DEFAULT,
  AUDIT_PERSON_RETENTION_MONTHS_DEFAULT,
  AREA_UNUSED_DAYS_DEFAULT,
  type RepoConfig,
  type GitAuthorMode,
  type AuditPersonMode,
} from "./repo-config.js";

export {
  EDGE_SUGGESTIONS_PATH,
  EDGE_SUGGESTION_DEFAULTS,
  EdgeSuggestionPolicyError,
  parseEdgeSuggestionPolicy,
  serializeEdgeSuggestionPolicy,
  EDGE_SUGGESTION_MIGRATION_SCRIPT,
  bundleTakesPart,
  bundlePairTakesPart,
  withinBundleOnly,
  isPersonalArea,
  suggestableRelations,
  type EdgeSuggestionPolicy,
  type EdgeSuggestionBundleRef,
  type EdgeSuggestionBundle,
} from "./edge-suggestion-policy.js";

export { RESET_CONFIRMATION } from "./guards.js";

export {
  exportBundleToOkf,
  exportNote,
  omissionReasonFor,
  serializeOkfVersion,
  type ExportInput,
  type ExportResult,
  type ExportedFile,
} from "./okf-export.js";

export {
  suggestPrecedence,
  type PrecedenceHint,
} from "./precedence.js";

export { ruleScopeOf, contradictionInForce, contradictionBlocks } from "./scope.js";

export {
  generateBundleIndex,
  notesOfBundle,
  type BundleIndexInput,
  type GeneratedBundleIndex,
} from "./bundle-index.js";

export {
  REFERRER_FILENAME,
  referrerPathFor,
  collectOutgoingReferences,
  serializeReferrerRegister,
  parseReferrerRegister,
  type ReferrerEntry,
  type ReferrerRegister,
} from "./referrers.js";

export { IdMinter } from "./ids.js";
export {
  type FileDefaultsPatch,
  applyFileDefaults,
  isReviewInterval,
  isOwner,
} from "./file-defaults.js";

// The decision point for permissions (ADR 0021).
export {
  authorize,
  POLICY_REASONS,
  type PolicyInput,
  type OfferInput,
  type CallInput,
  type ConfirmInput,
  type Decision,
  type PolicyBundle,
  type PolicyAsker,
  type PolicyCapability,
  type PolicyEndpoint,
  type PolicyRoleRule,
  type PolicyTarget,
} from "./policy.js";
export {
  exceptionStatus,
  exceptionStatusIndexed,
  indexedApproval,
  exceptionHolds,
  assertApprovalForm,
  assertApprovalAuthorship,
  approvalChanges,
  approvalStampsIn,
  type ExceptionStatus,
} from "./approval.js";
export {
  edgeClass,
  edgeClassOfRole,
  bindsConfirmation,
  edgeConfirmationStatus,
  rejectedFor,
  assertEdgeJudgementForm,
  assertEdgeJudgementAuthorship,
  type EdgeClass,
  type EdgeConfirmationStatus,
  type EdgeJudgementWho,
} from "./confirmation.js";
