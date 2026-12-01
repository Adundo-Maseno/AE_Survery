# Graph Report - AE_Survery  (2026-12-01)

## Corpus Check
- 27 files · ~220,451 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 2, .css 2, .gs 1)

## Summary
- 1637 nodes · 3963 edges · 69 communities (59 shown, 10 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 47 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `84b187db`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- AESurveyStore
- zs
- field-app.js
- chart.umd.min.js
- i
- P
- app.js
- Fs
- showToast
- z
- analytics.js
- de
- commitImportedCsvResponses
- Os
- t
- askSurveyQuestion
- en
- db.js
- A
- .parse
- Da
- qa
- ja
- Ji
- pa
- handleGlobalKeydown
- report-export.js
- .getParsed
- I
- bs
- manifest.json
- text-intelligence.js
- Key Highlights & Capabilities
- escapeHtml
- $n
- builder.js
- e
- templates.js
- collector.js
- i18n.js
- steps
- adr/README.md
- m
- C
- ._computeLabelItems
- qrcode.js
- renderAnalyzeStage
- cleanQuestionTitle
- Qi
- ae
- mean
- boot
- .buildOrUpdateElements
- _computeLongitudinalData
- mountCharts
- renderSingleQuestionAnalyticsCard
- updateElements
- .getLabels
- run-tests.js
- .isHorizontal
- e
- copyText
- downloadBlob
- _update
- wi
- closePersonnelModals
- runQuestionAiSummary

## God Nodes (most connected - your core abstractions)
1. `render()` - 149 edges
2. `AESurveyStore` - 108 edges
3. `showToast()` - 90 edges
4. `zs` - 73 edges
5. `i` - 71 edges
6. `Os` - 58 edges
7. `render()` - 47 edges
8. `showToast()` - 32 edges
9. `$n` - 28 edges
10. `renderAnalyzeStage()` - 27 edges

## Surprising Connections (you probably didn't know these)
- `ADR 0004 Offline-First PWA Storage` --specifies--> `sw.js (Service Worker v3.43)`  [EXTRACTED]
  docs/adr/0004-offline-first-pwa-service-worker-storage.md → sw.js
- `index.html (Admin Studio Shell)` --references--> `manifest.json (Admin PWA)`  [EXTRACTED]
  index.html → manifest.json
- `field.html (PWA Collector Shell)` --references--> `manifest-collector.json (Field PWA)`  [EXTRACTED]
  field.html → manifest-collector.json
- `field.html (PWA Collector Shell)` --implements--> `sw.js (Service Worker v3.43)`  [EXTRACTED]
  field.html → sw.js
- `index.html (Admin Studio Shell)` --implements--> `sw.js (Service Worker v3.43)`  [EXTRACTED]
  index.html → sw.js

## Import Cycles
- None detected.

## Communities (69 total, 10 thin omitted)

### Community 0 - "AESurveyStore"
Cohesion: 0.06
Nodes (4): AESurveyStore, getInitialPersonnelSeed(), getInitialSeedData(), resolve()

### Community 1 - "zs"
Cohesion: 0.12
Nodes (3): d(), Si(), zs

### Community 2 - "field-app.js"
Cohesion: 0.06
Nodes (111): addRepeatRow(), applyPendingCloudSurveyUpdate(), attachCanvasSignatureListeners(), boot(), buildResumeUrl(), cancelAutoRedirect(), captureGPS(), clearAudioRecording() (+103 more)

### Community 3 - "chart.umd.min.js"
Cohesion: 0.03
Nodes (41): add(), addControllers(), addPlugins(), addScales(), be(), Bi(), dataset(), destroy() (+33 more)

### Community 4 - "i"
Cohesion: 0.05
Nodes (11): Bs(), Ce(), ea(), i, js(), k(), Ks, ra() (+3 more)

### Community 5 - "P"
Cohesion: 0.08
Nodes (19): at(), _calculateBarIndexPixels(), dt(), Fa, fi(), _getStackCount(), _getStackIndex(), _getStacks() (+11 more)

### Community 6 - "app.js"
Cohesion: 0.06
Nodes (74): RFC-2822, addQuestionOption(), appendQuestionAfter(), appendSubQuestion(), clearAiSurveyFile(), clearSurveySelection(), closeAiSurveyModal(), closeAssignTaskModal() (+66 more)

### Community 7 - "Fs"
Cohesion: 0.14
Nodes (9): apply(), color(), constructor(), describe(), Fs, i(), ne(), oe() (+1 more)

### Community 8 - "showToast"
Cohesion: 0.04
Nodes (51): addQuestionToActivePage(), addSurveyPage(), applySurveyThemePreset(), archiveSurveyConfirm(), autoTranslateSurvey(), bulkArchiveSelectedSurveys(), bulkDeleteSelectedSurveys(), captureFieldGPS() (+43 more)

### Community 9 - "z"
Cohesion: 0.23
Nodes (3): An(), Ci(), On

### Community 10 - "analytics.js"
Cohesion: 0.03
Nodes (28): analyzeVerbatims(), buildFilteredReportUrl(), clearQuestionSearchTimers(), _computeFieldOpsMetrics(), computeResponseScore(), computeStratifiedQuotas(), copyFilteredReportUrl(), deleteCustomTheme() (+20 more)

### Community 11 - "de"
Cohesion: 0.11
Nodes (11): de(), Et(), It(), jt(), ke(), numeric(), rt(), se() (+3 more)

### Community 12 - "commitImportedCsvResponses"
Cohesion: 0.17
Nodes (16): autoMapImportColumns(), coerceImportedValue(), commitImportedCsvResponses(), computeFnv1aHash(), _deriveDatasetTitleFromFileName(), _detectCsvDelimiter(), handleImportCsvFile(), inferSurveySchemaFromDataset() (+8 more)

### Community 14 - "t"
Cohesion: 0.15
Nodes (13): bn(), buildLookupTable(), ct(), getDecimalForValue(), getLabelAndValue(), initOffsets(), ka(), Ma() (+5 more)

### Community 15 - "askSurveyQuestion"
Cohesion: 0.40
Nodes (5): _answerSurveyOfflineFallback(), askSurveyQuestion(), getAskSurveyHistory(), pinAskAnswerToBrief(), renderAskSurveyDrawer()

### Community 16 - "en"
Cohesion: 0.14
Nodes (7): en, r(), _generate(), _getTimestampsForTable(), Ja(), tn(), vt()

### Community 17 - "db.js"
Cohesion: 0.09
Nodes (31): RFC-6962, AE_DEFAULT_GAS_CONFIG, AE_STORAGE_KEYS, buildRecordDigestPayload(), canonicalStringify(), _collectSurveyQuestions(), computeRecordHash(), computeSyncFallbackHash() (+23 more)

### Community 18 - "A"
Cohesion: 0.13
Nodes (20): A(), afterDatasetsUpdate(), _e(), ei(), Gs(), H(), He(), j() (+12 more)

### Community 20 - "Da"
Cohesion: 0.13
Nodes (4): Da, mn(), xn(), yn

### Community 22 - "ja"
Cohesion: 0.10
Nodes (7): configure(), getPixelForTick(), getPixelForValue(), getValueForPixel(), ja, mt(), Va

### Community 23 - "Ji"
Cohesion: 0.09
Nodes (12): Ae(), as(), cs(), ds(), gs, hs(), Ji, ns() (+4 more)

### Community 25 - "handleGlobalKeydown"
Cohesion: 0.10
Nodes (25): cancelKioskPinPrompt(), closeAssignTeamModal(), closePasteOutlineModal(), closeSyncSettingsModal(), closeTemplateLibraryModal(), formatPendingSyncMeta(), getPendingSyncItems(), handleGlobalKeydown() (+17 more)

### Community 26 - "report-export.js"
Cohesion: 0.23
Nodes (19): buildBlankQuestionnaireHTML(), buildExecutiveReportHTML(), buildSlideDeckHTML(), _cleanTitle(), _computeQuestionBreakdown(), _esc(), exportBlankFormPDF(), exportPDF() (+11 more)

### Community 28 - "I"
Cohesion: 0.26
Nodes (6): Di(), generateLabels(), I(), Nn(), ya(), z()

### Community 30 - "manifest.json"
Cohesion: 0.12
Nodes (15): background_color, categories, description, display, display_override, icons, id, name (+7 more)

### Community 31 - "text-intelligence.js"
Cohesion: 0.11
Nodes (45): analyzeVerbatims(), _assignDynamicThemes(), _betaInc(), _buildTopTermsFromCounts(), _cleanQuestionTitle(), computeThemeScoreImpact(), _customThemesStorageKey(), deleteCustomTheme() (+37 more)

### Community 32 - "Key Highlights & Capabilities"
Cohesion: 0.18
Nodes (10): 1. Operations Management Portal (`index.html`), 2. Standalone Mobile Field PWA (`field.html`), 3. Cryptographic Integrity & Agronomic Anomaly Detection, 4. Serverless Google Sheets & Google Drive Backend (`Code.gs`), A. Deploying Google Apps Script (`Code.gs`), AE Survey — Enterprise Offline-First Field & Cloud Survey Platform, B. Personnel Access Roster & RBAC Roles, File Directory Reference (+2 more)

### Community 33 - "escapeHtml"
Cohesion: 0.20
Nodes (16): computeChannelAttribution(), computePortfolioRollup(), escapeAttr(), escapeHtml(), escapeJs(), exportPortfolioRollupCSV(), getOverviewSurveyMetric(), renderDashboard() (+8 more)

### Community 34 - "$n"
Cohesion: 0.16
Nodes (6): afterInit(), Fn(), initialize(), jn(), $n, x()

### Community 35 - "builder.js"
Cohesion: 0.13
Nodes (14): getSavedLibraryQuestions(), QUESTION_TYPES_CATALOG, renderBuilder(), renderLibrarySidebar(), renderLiveSimulator(), renderLogicFlowMap(), renderPreFlightPanel(), renderQuestionBankSidebar() (+6 more)

### Community 36 - "e"
Cohesion: 0.22
Nodes (9): beforeLayout(), cn(), da(), hn(), ln(), parseArrayData(), parsePrimitiveData(), rn() (+1 more)

### Community 37 - "templates.js"
Cohesion: 0.52
Nodes (6): buildSurveyFromTemplate(), extractInlineOptions(), inferQuestionTypeAndOptions(), parseOutlineToSurvey(), remapPipingTokens(), uid()

### Community 38 - "collector.js"
Cohesion: 0.14
Nodes (26): buildEmbedIframeSnippet(), buildQRPosterHTML(), buildWhatsAppShareUrl(), compressFieldPhotoDataUrl(), copyUnusedInviteLinks(), getSafeBrandLogo(), getSafeRedirectUrl(), getSurveyShareUrl() (+18 more)

### Community 39 - "i18n.js"
Cohesion: 0.31
Nodes (10): autoTranslateSurvey(), autoTranslateSurveyAsync(), getCanonicalEnglishAnswer(), getLanguage(), localizeSurvey(), t(), translateCompoundPhrase(), translatePhrase() (+2 more)

### Community 40 - "steps"
Cohesion: 0.12
Nodes (15): jobs, test, name, on, pull_request, push, branches, branches (+7 more)

### Community 41 - "adr/README.md"
Cohesion: 0.14
Nodes (14): field.html (PWA Collector Shell), index.html (Admin Studio Shell), manifest.json (Admin PWA), manifest-collector.json (Field PWA), sw.js (Service Worker v3.43), Code.gs (Google Apps Script Backend), ADR 0001 Offline Chart.js, ADR 0002 Merkle Audit & SHA256 (+6 more)

### Community 42 - "m"
Cohesion: 0.09
Nodes (25): Aa(), Ai(), ca(), draw(), Fe(), ft(), Ge(), getMaxOverflow() (+17 more)

### Community 43 - "C"
Cohesion: 0.22
Nodes (10): beforeDatasetDraw(), beforeDatasetsDraw(), beforeDraw(), C(), kn(), ot(), parse(), vn() (+2 more)

### Community 44 - "._computeLabelItems"
Cohesion: 0.14
Nodes (5): Es(), Is(), L(), Le(), Rs()

### Community 45 - "qrcode.js"
Cohesion: 0.38
Nodes (3): drawToCanvas(), generate(), QRCode()

### Community 47 - "renderAnalyzeStage"
Cohesion: 0.18
Nodes (22): auditDataQuality(), bulkFlagHygieneRecords(), computeDataHygiene(), getCategoricalQuestions(), getContinuousValue(), getNumericQuestions(), renderAgronomicCorrelationsTab(), renderAnalyzeStage() (+14 more)

### Community 48 - "cleanQuestionTitle"
Cohesion: 0.22
Nodes (20): cleanQuestionTitle(), exportExcelWorkbook(), exportQuestionCsv(), exportVerbatimCsv(), _extractMediaItems(), _extractResponseLocationValue(), formatAnswerDisplay(), _formatVerbatimDate() (+12 more)

### Community 50 - "ae"
Cohesion: 0.08
Nodes (16): ae, ee(), ie(), te(), ALLOWED_CDN_HOSTS, APP_SHELL_ASSETS, cleanAnswersForSwSync(), idbDeleteMany() (+8 more)

### Community 52 - "mean"
Cohesion: 0.14
Nodes (22): betaInc(), chiSquarePValue(), chiSquareTest(), cohensD(), fDistributionPValue(), gammaLowerSeries(), gammaUpperContinuedFraction(), invertMatrix() (+14 more)

### Community 53 - "boot"
Cohesion: 0.12
Nodes (21): applyResponseAnswerEdit(), approveSingleResponse(), boot(), checkGeminiModelsHealth(), editResponseAnswerPrompt(), flagSingleResponse(), generateSurveyFromAiOrDoc(), getCurrentUser() (+13 more)

### Community 54 - ".buildOrUpdateElements"
Cohesion: 0.17
Nodes (4): Ms(), Ps(), Ss(), yt()

### Community 55 - "_computeLongitudinalData"
Cohesion: 0.22
Nodes (9): _computeLongitudinalData(), _extractWaveChoiceValues(), formatQuestionTypeLabel(), _formatWaveNumber(), _formatWavePValue(), _isWaveChoiceQuestion(), _isWaveNumericQuestion(), _normalizeWaveQuestionTitle() (+1 more)

### Community 56 - "mountCharts"
Cohesion: 0.29
Nodes (10): destroyCharts(), forecastCompletion(), getCountryGeoFocus(), getOptimalDevicePixelRatio(), mountCharts(), mountForensicsChart(), mountGpsLogMap(), mountLisaMap() (+2 more)

### Community 57 - "renderSingleQuestionAnalyticsCard"
Cohesion: 0.13
Nodes (19): _buildAskSurveyContext(), _buildBriefingPlainText(), _buildNlpCacheKey(), _cachedAnalyzeVerbatims(), _cachedSynthesizeQuestionInsights(), computeQuestionSkipFunnel(), copyVerbatimBriefing(), generateAndPublishAiBrief() (+11 more)

### Community 58 - "updateElements"
Cohesion: 0.20
Nodes (6): _calculateBarValuePixels(), _getRuler(), _s(), updateElements(), wt(), ys()

### Community 59 - ".getLabels"
Cohesion: 0.20
Nodes (5): buildTicks(), determineDataLimits(), g(), ia(), init()

### Community 60 - "run-tests.js"
Cohesion: 0.11
Nodes (6): assert, { execFileSync }, fs, path, ROOT, vm

### Community 61 - ".isHorizontal"
Cohesion: 0.36
Nodes (3): Ln, _refresh(), start()

### Community 62 - "e"
Cohesion: 0.15
Nodes (11): bt(), e, getCenterPoint(), inRange(), _notify(), pt(), Qa(), t() (+3 more)

### Community 63 - "copyText"
Cohesion: 0.40
Nodes (5): copyLiveReportLink(), copyText(), generateSurveyInvites(), getLiveReportUrl(), openLiveReport()

### Community 64 - "downloadBlob"
Cohesion: 0.29
Nodes (7): computeCanonicalDigest(), downloadBlob(), downloadStandaloneFieldApp(), exportResponsesPackJSON(), exportSurveyResponsesCSV(), exportSurveySchemaJSON(), importJSONPackFile()

### Community 65 - "_update"
Cohesion: 0.29
Nodes (5): addElements(), stop(), Ui(), _update(), Vs

### Community 67 - "closePersonnelModals"
Cohesion: 0.67
Nodes (3): closePersonnelModals(), savePersonnel(), saveResetPin()

### Community 69 - "runQuestionAiSummary"
Cohesion: 0.60
Nodes (5): getCachedQuestionAiSummary(), _getQuestionAiCacheKey(), _loadQuestionAiSummaryCache(), runQuestionAiSummary(), _saveQuestionAiSummaryCache()

## Knowledge Gaps
- **7 isolated node(s):** `RFC-2822`, `RFC-6962`, `manifest.json (Admin PWA)`, `manifest-collector.json (Field PWA)`, `Code.gs (Google Apps Script Backend)` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 272 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `zs` connect `zs` to `chart.umd.min.js`, `e`, `._computeLabelItems`, `.draw`, `en`, `A`, `qa`, `ja`, `.getLabels`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **What connects `RFC-2822`, `RFC-6962`, `manifest.json (Admin PWA)` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `AESurveyStore` be split into smaller, more focused modules?**
  _Cohesion score 0.057166257166257166 - nodes in this community are weakly interconnected._
- **Why does `Os` connect `Os` to `chart.umd.min.js`, `.parse`, `.buildOrUpdateElements`, `pa`, `updateElements`, `.getParsed`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `zs` be split into smaller, more focused modules?**
  _Cohesion score 0.11764705882352941 - nodes in this community are weakly interconnected._
- **Why does `i` connect `i` to `chart.umd.min.js`, `P`, `m`, `de`, `A`, `Ji`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `field-app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.061946902654867256 - nodes in this community are weakly interconnected._