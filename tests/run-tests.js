#!/usr/bin/env node
/**
 * AE Survey — Zero-Dependency Automated Regression & Smoke Test Suite
 * Run locally or in CI via: node tests/run-tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;

function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  ✓ ${name}`);
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      console.error('   ', err && err.stack ? err.stack : err);
      process.exitCode = 1;
      throw err;
    });
}

(async () => {
  console.log('AE Survey Regression Test Suite\n');

  // 1. Syntax check all JS modules + sw.js
  await test('Syntax check all JS modules and sw.js', () => {
    const jsDir = path.join(ROOT, 'js');
    const files = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).map((f) => path.join(jsDir, f));
    files.push(path.join(ROOT, 'sw.js'));
    files.forEach((f) => {
      execFileSync(process.execPath, ['-c', f], { stdio: 'pipe' });
    });
  });

  // Load frontend modules in a clean mock browser global
  const storage = {};
  global.localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
    get length() { return Object.keys(storage).length; },
    key: (i) => Object.keys(storage)[i] || null
  };
  global.window = global;
  Object.defineProperty(global, 'navigator', { value: { onLine: true, userAgent: 'Node-CI' }, configurable: true });
  global.location = {
    origin: 'https://ae-survey.pages.dev',
    pathname: '/field.html',
    search: '?survey=s_ci&utm_source=whatsapp&utm_campaign=ci_q4&prefill_q_reg=Nakuru'
  };
  global.document = { getElementById: () => null };
  global.AEApp = {
    isPublicReportMode: false,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    escapeAttr: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    escapeJs: (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n'),
    getLiveReportUrl: (sid) => `https://ae-survey.pages.dev/index.html?view=report&survey=${encodeURIComponent(sid)}`,
    render: () => {},
    showToast: () => {},
    syncResponseReviewToCloud: () => {}
  };

  eval(fs.readFileSync(path.join(ROOT, 'js/text-intelligence.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js/analytics.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js/builder.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js/collector.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js/report-export.js'), 'utf8'));

  const survey = {
    id: 's_ci',
    title: 'CI Field Evaluation',
    branding: { thankYouTitle: 'Asante!', thankYouMessage: 'Recorded cleanly.' },
    reportAccess: { passcode: '1234', hideOpenEnded: false, hideGallery: false },
    scoring: { enabled: true, showScoreToRespondent: true, tiers: [{ label: 'Gold / Pass', minPct: 80 }, { label: 'Needs Support', minPct: 0 }] },
    stratifiedQuotas: { enabled: true, questionId: 'q_reg', targets: { Nakuru: 2, Kisumu: 2 }, warnWhenFull: true },
    pages: [{
      id: 'p1',
      title: 'Section 1',
      questions: [
        { id: 'q_reg', type: 'multiple_choice', title: 'Region', options: ['Nakuru', 'Kisumu'], optionPoints: { Nakuru: 10, Kisumu: 5 }, logic: { enabled: true, value: 'Kisumu', target: 'END_SURVEY' } },
        { id: 'q_yield', type: 'number_yield', title: 'Yield (kg)' },
        { id: 'q_fb', type: 'long_text', title: 'Feedback', displayRule: { enabled: true, sourceQuestionId: 'q_reg', mode: 'equals', value: 'Nakuru' } }
      ]
    }]
  };

  const now = new Date().toISOString();
  const responses = [
    { id: 'r1', surveyId: 's_ci', enumerator: 'Alice', submittedAt: now, syncStatus: 'synced', reviewStatus: 'approved', durationSeconds: 200, answers: { q_reg: 'Nakuru', q_yield: 100, q_fb: 'Delivery speed was great <script>alert(1)</script>' } },
    { id: 'r2', surveyId: 's_ci', enumerator: 'Alice', submittedAt: now, syncStatus: 'synced', reviewStatus: 'approved', durationSeconds: 200, answers: { q_reg: 'Nakuru', q_yield: 100, q_fb: 'Delivery speed was great <script>alert(1)</script>' } },
    { id: 'r3', surveyId: 's_ci', enumerator: 'Bob', submittedAt: now, syncStatus: 'synced', durationSeconds: 25, answers: { q_reg: 'Kisumu', q_yield: 110, q_fb: 'asdf' } },
    { id: 'r4', surveyId: 's_ci', enumerator: 'Carol', submittedAt: now, syncStatus: 'synced', durationSeconds: 180, answers: { q_reg: 'Kisumu', q_yield: 105, q_fb: 'Please lower pricing and improve dispatch' } },
    { id: 'r5', surveyId: 's_ci', enumerator: 'Dan', submittedAt: now, syncStatus: 'queued', durationSeconds: 190, answers: { q_reg: 'Nakuru', q_yield: 50000 } }
  ];

  global.aeStore = {
    settings: { gasWebAppUrl: '' },
    surveys: [survey],
    responses,
    getSurveyById: (id) => (id === 's_ci' ? survey : null),
    getQuestionsForSurvey: (s) => (s.pages || []).flatMap((p) => p.questions || []),
    getResponsesForSurvey: () => responses,
    getCollectorsForSurvey: () => [],
    getRunnerDraft: () => null,
    clearRunnerDraft: () => {},
    upsertSurvey: (s) => s,
    flagResponse: () => {}
  };

  // 2. Open-ended substantive synthesis + XSS escaping
  await test('Open-ended substantive synthesis & XSS escaping', () => {
    const analysis = AETeXtEngine.analyzeVerbatims(responses, survey, { questionId: 'q_fb' });
    const insights = AETeXtEngine.synthesizeQuestionInsights(analysis, survey, survey.pages[0].questions[2]);
    assert(insights.narrative.length > 30 && !insights.narrative.includes('sentiment is'));
    const cardHtml = AEAnalytics.renderSingleQuestionAnalyticsCard(survey.pages[0].questions[2], 2, responses, survey, { label: '3', isSub: false });
    assert(cardHtml.includes('Overall Synthesis') && !cardHtml.includes('<script>alert(1)</script>'));
  });

  // 3. Slice-by-Answer, Quotas, Scoring, Data Hygiene, Skip Funnel
  await test('Slice-by-Answer, Stratified Quotas, Scoring, Data Hygiene, and Skip Funnel', () => {
    AEAnalytics.setAnswerFilterQuestion('q_reg');
    AEAnalytics.setAnswerFilterValue('Kisumu');
    assert.strictEqual(AEAnalytics.getFilteredResponses('s_ci').length, 2);
    AEAnalytics.resetFilters();

    const sq = AEAnalytics.computeStratifiedQuotas(survey, responses);
    assert.strictEqual(sq.rows.find((r) => r.option === 'Nakuru').isFull, true);

    const sc = AEAnalytics.computeResponseScore(survey, responses[0].answers);
    assert.strictEqual(sc.pct, 100);
    assert.strictEqual(sc.tier, 'Gold / Pass');

    const hygiene = AEAnalytics.computeDataHygiene(survey, responses);
    assert(hygiene.nearDuplicates.length >= 1 && hygiene.numericOutliers.length >= 1 && hygiene.gibberishTexts.length >= 1);

    const funnel = AEAnalytics.computeQuestionSkipFunnel(survey, responses);
    assert.strictEqual(funnel.find((f) => f.qId === 'q_fb').skipped, 1);
  });

  // 4. Builder Pre-Flight, Logic Map, Inline Thank-You, Blank Form Export
  await test('Builder Pre-Flight Linter, Logic Flow Map, Inline Thank-You, and Blank Form PDF', () => {
    const audit = AEBuilder.runPreFlightAudit(survey);
    assert.strictEqual(audit.ok, true);
    AEBuilder.showLogicMap = true;
    const bHtml = AEBuilder.renderBuilder(survey);
    assert(bHtml.includes('Survey Logic &amp; Branching Flow Map') && bHtml.includes('End Survey') && bHtml.includes('Survey Closing &amp; Thank-You Screen'));
    const blank = AEReportExport.buildBlankQuestionnaireHTML(survey, { lang: 'en' });
    assert(blank.includes('Printable Questionnaire') && blank.includes('Asante!'));
  });

  // 5. Collector Pre-Fill/UTM & Website Embed Snippet
  await test('Collector URL pre-fill, UTM tracking, and Website Embed snippet', () => {
    AECollector.initRunnerForSurvey(survey, true);
    assert.strictEqual(AECollector.draftAnswers.q_reg, 'Nakuru');
    assert.strictEqual(AECollector.campaignMeta.source, 'whatsapp');
    const iframe = AECollector.buildEmbedIframeSnippet('s_ci', 680);
    assert(iframe.includes('<iframe') && iframe.includes('embed=1') && iframe.includes('height="680"'));
    const fieldHtml = fs.readFileSync(path.join(ROOT, 'field.html'), 'utf8');
    assert(fieldHtml.includes('ae-embed-mode') && fieldHtml.includes('embed=1'));
  });

  // 6. Code.gs Gemini Discovery + Fallback Chain + Multimodal Doc Upload + Audit Answer Edit
  await test('Code.gs Gemini REST discovery, fallback chain, and PDF doc upload', () => {
    const propStore = { GEMINI_API_KEY: 'ci-key' };
    const gasSandbox = {
      Logger: { log: () => {} },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (k) => propStore[k] || null,
          setProperty: (k, v) => { propStore[k] = String(v); }
        })
      },
      UrlFetchApp: {
        fetch: (url) => {
          if (url.includes('/v1beta/models?')) {
            return {
              getResponseCode: () => 200,
              getContentText: () => JSON.stringify({
                models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }]
              })
            };
          }
          if (url.includes('gemini-3.')) {
            return { getResponseCode: () => 404, getContentText: () => 'not found' };
          }
          return {
            getResponseCode: () => 200,
            getContentText: () => JSON.stringify({
              candidates: [{ content: { parts: [{ text: '{"title":"Doc Survey","pages":[{"title":"P1","questions":[{"type":"short_text","title":"Name"}]}]}' }] } }]
            })
          };
        }
      }
    };
    vm.createContext(gasSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8'), gasSandbox);
    const res = gasSandbox.generateSurveyWithGemini_({
      documentFile: { name: 'doc.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0xLjQ=' }
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.model, 'gemini-2.5-flash');
    assert.strictEqual(propStore.GEMINI_LAST_WORKING_MODEL, 'gemini-2.5-flash');
  });

  // 7. Evidence Gallery methods exist and work without throwing
  await test('Evidence Gallery methods (pin, lightbox, download) exist and do not throw', () => {
    assert.strictEqual(typeof AEAnalytics.togglePinGalleryItem, 'function');
    assert.strictEqual(typeof AEAnalytics.openGalleryLightbox, 'function');
    assert.strictEqual(typeof AEAnalytics.closeGalleryLightbox, 'function');
    assert.strictEqual(typeof AEAnalytics.downloadMediaItem, 'function');

    const prevCreateElement = global.document.createElement;
    let clickedDownload = null;
    global.document.createElement = (tag) => {
      const el = { tagName: tag, href: '', download: '', click() { clickedDownload = this.download; } };
      return el;
    };
    try {
      AEAnalytics._galleryItemsByKey = {
        'r1__q_photo': {
          key: 'r1__q_photo',
          kind: 'photo',
          src: 'data:image/jpeg;base64,AAAA',
          questionId: 'q_photo',
          responseId: 'r1'
        }
      };

      AEAnalytics.togglePinGalleryItem('s_ci', 'r1__q_photo');
      assert(AEAnalytics.getPinnedGalleryItems('s_ci').includes('r1__q_photo'));
      AEAnalytics.togglePinGalleryItem('s_ci', 'r1__q_photo');
      assert(!AEAnalytics.getPinnedGalleryItems('s_ci').includes('r1__q_photo'));

      AEAnalytics.openGalleryLightbox('r1__q_photo');
      assert.strictEqual(AEAnalytics.galleryLightboxKey, 'r1__q_photo');
      AEAnalytics.closeGalleryLightbox();
      assert.strictEqual(AEAnalytics.galleryLightboxKey, null);

      AEAnalytics.downloadMediaItem('r1__q_photo');
      assert.strictEqual(clickedDownload, 'AE_Evidence_q_photo_r1.jpg');
      // Missing item key should be a safe no-op
      AEAnalytics.downloadMediaItem('nonexistent_key');
    } finally {
      global.document.createElement = prevCreateElement;
    }
  });

  // 8. Public Report reportAccess.hideOpenEnded privacy enforcement
  await test('Public Report enforces reportAccess.hideOpenEnded privacy guard', () => {
    const privateSurvey = Object.assign({}, survey, {
      reportAccess: { passcode: '', hideOpenEnded: true, hideGallery: true }
    });
    const prevGetActive = global.aeStore.getActiveSurvey;
    const prevGetById = global.aeStore.getSurveyById;
    global.aeStore.getActiveSurvey = () => privateSurvey;
    global.aeStore.getSurveyById = (id) => (id === 's_ci' ? privateSurvey : null);
    AEApp.isPublicReportMode = true;

    try {
      AEAnalytics.activeTab = 'summary';
      AEAnalytics.openQuestionInVerbatimTab('q_fb');
      assert.strictEqual(AEAnalytics.activeTab, 'summary', 'openQuestionInVerbatimTab must not switch to text tab when hideOpenEnded is true');

      AEAnalytics.activeTab = 'text';
      const html = AEAnalytics.renderAnalyzeStage(privateSurvey);
      assert.strictEqual(AEAnalytics.activeTab, 'summary', 'renderAnalyzeStage must normalize activeTab away from text when hideOpenEnded is true');
      assert(!html.includes('openQuestionInVerbatimTab('), 'Verbatim drilldown buttons must be hidden in public report mode when hideOpenEnded is true');
    } finally {
      AEApp.isPublicReportMode = false;
      AEAnalytics.activeTab = 'summary';
      global.aeStore.getActiveSurvey = prevGetActive;
      global.aeStore.getSurveyById = prevGetById;
    }
  });

  // 9. Blank numeric answers must NOT be coerced to 0 and flagged as outliers
  await test('computeDataHygiene ignores blank/null/undefined numeric answers', () => {
    const numericResponses = [
      { id: 'n1', surveyId: 's_ci', enumerator: 'A', submittedAt: now, durationSeconds: 180, answers: { q_yield: 100 } },
      { id: 'n2', surveyId: 's_ci', enumerator: 'B', submittedAt: now, durationSeconds: 180, answers: { q_yield: 102 } },
      { id: 'n3', surveyId: 's_ci', enumerator: 'C', submittedAt: now, durationSeconds: 180, answers: { q_yield: 104 } },
      { id: 'n4', surveyId: 's_ci', enumerator: 'D', submittedAt: now, durationSeconds: 180, answers: { q_yield: 98 } },
      { id: 'n5', surveyId: 's_ci', enumerator: 'E', submittedAt: now, durationSeconds: 180, answers: { q_yield: 101 } },
      { id: 'n_empty', surveyId: 's_ci', enumerator: 'F', submittedAt: now, durationSeconds: 180, answers: { q_yield: '' } },
      { id: 'n_space', surveyId: 's_ci', enumerator: 'G', submittedAt: now, durationSeconds: 180, answers: { q_yield: '   ' } },
      { id: 'n_null', surveyId: 's_ci', enumerator: 'H', submittedAt: now, durationSeconds: 180, answers: { q_yield: null } },
      { id: 'n_undef', surveyId: 's_ci', enumerator: 'I', submittedAt: now, durationSeconds: 180, answers: {} }
    ];
    const hygiene = AEAnalytics.computeDataHygiene(survey, numericResponses);
    const flaggedIds = hygiene.numericOutliers.map((o) => o.responseId);
    assert(!flaggedIds.includes('n_empty'), 'Empty string must not be flagged as 0 outlier');
    assert(!flaggedIds.includes('n_space'), 'Whitespace string must not be flagged as 0 outlier');
    assert(!flaggedIds.includes('n_null'), 'null must not be flagged as 0 outlier');
    assert(!flaggedIds.includes('n_undef'), 'undefined must not be flagged as 0 outlier');
    assert.strictEqual(hygiene.numericOutliers.length, 0);
  });

  // 10. Per-survey askSurveyHistory isolation
  await test('Ask Your Survey history is isolated per surveyId', () => {
    AEAnalytics.askSurveyHistoryBySurvey = {};
    AEAnalytics.askSurveyHistoryBySurvey['s_alpha'] = [{ question: 'Alpha Q', answer: 'Alpha A', timestamp: now }];
    AEAnalytics.askSurveyHistoryBySurvey['s_beta'] = [{ question: 'Beta Q', answer: 'Beta A', timestamp: now }];

    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_alpha').length, 1);
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_alpha')[0].question, 'Alpha Q');
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_beta').length, 1);
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_beta')[0].question, 'Beta Q');
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_gamma').length, 0);

    AEAnalytics.clearAskSurveyHistory('s_alpha');
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_alpha').length, 0);
    assert.strictEqual(AEAnalytics.getAskSurveyHistory('s_beta').length, 1, 'Clearing survey A must not affect survey B');
  });

  // 11. survey.versionHistory stored in localStorage rather than serialized into survey object
  await test('AESurveyStore stores survey versionHistory in localStorage, not on survey object', () => {
    const dbStorage = {};
    const dbSandbox = {
      console,
      Date,
      Math,
      JSON,
      Object,
      Array,
      Set,
      Map,
      RegExp,
      Error,
      Promise,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      localStorage: {
        getItem: (k) => (k in dbStorage ? dbStorage[k] : null),
        setItem: (k, v) => { dbStorage[k] = String(v); },
        removeItem: (k) => { delete dbStorage[k]; }
      },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/index.html', search: '' }
    };
    dbSandbox.window = dbSandbox;
    vm.createContext(dbSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8'), dbSandbox);

    const store = dbSandbox.window.aeStore;
    store.settings.gasWebAppUrl = 'https://script.google.com/macros/s/ci-test/exec';
    const legacySurvey = {
      id: 'srv_ver_test',
      title: 'Version Test V2',
      schemaVersion: 2,
      pages: [{ id: 'p1', title: 'P1', questions: [{ id: 'q1', type: 'short_text', title: 'Name' }] }],
      versionHistory: [{ version: 1, savedAt: now, savedBy: 'Admin', questionCount: 1, title: 'Legacy V1', pages: [] }]
    };

    const saved1 = store.upsertSurvey(legacySurvey, false);
    assert.strictEqual(saved1.versionHistory, undefined, 'versionHistory must not be attached to survey object');
    assert(!JSON.stringify(saved1).includes('versionHistory'), 'versionHistory must not serialize into survey JSON');

    // Modify schema to create an automatic snapshot
    const saved2 = store.upsertSurvey({
      id: 'srv_ver_test',
      title: 'Version Test V2',
      pages: [{ id: 'p1', title: 'P1', questions: [{ id: 'q1', type: 'short_text', title: 'Full Name' }, { id: 'q2', type: 'number_yield', title: 'Yield' }] }]
    }, false);
    assert.strictEqual(saved2.versionHistory, undefined);

    const rawLocal = dbStorage['ae_survey_versions_srv_ver_test'];
    assert(rawLocal && rawLocal.length > 2, 'Version history must be persisted under ae_survey_versions_<surveyId> in localStorage');
    const hist = store.getSurveyVersionHistory('srv_ver_test');
    assert(Array.isArray(hist) && hist.length >= 2, 'getSurveyVersionHistory must return migrated + newly snapshotted versions');
  });

  // 12. Code.gs unknown doPost action rejection, readAnswersFromDedicatedSheet_ c=9 offset, UPSERT_PERSONNEL role lock
  await test('Code.gs rejects unknown doPost actions, reads dedicated sheet from c=9, and locks non-admin personnel role', () => {
    const propStore = { AE_SYNC_TOKEN: 'ci-secret-token' };
    const personnelRows = [
      ['ID', 'FullName', 'Role', 'County', 'SubCounty', 'Phone', 'Email', 'SupervisorId', 'AssignedSurveys', 'Status', 'PinCode', 'UpdatedAt', 'TaskQuotas'],
      ['enum_01', 'Jane Enum', 'enumerator', 'Nakuru', '', '0700', 'jane@ae.test', 'sup_01', 'srv_a', 'Active', "'1234", now, '{}']
    ];
    const dedicatedRows = [
      ['ResponseID', 'SubmittedAt', 'Enumerator', 'County', 'GPS', 'DurationSec', 'SyncStatus', 'ReviewStatus', 'Administered Language', 'Q1: County', 'Q2a: Custom Metric'],
      ['resp_ded_1', now, 'Jane Enum', 'Nakuru', '', 120, 'synced', 'approved', 'sw', 'Nakuru', '42']
    ];

    function makeMockSheet(name, data) {
      return {
        getName: () => name,
        getLastRow: () => data.length,
        getLastColumn: () => (data[0] ? data[0].length : 0),
        getRange: (row, col, numRows, numCols) => ({
          getValues: () => {
            const out = [];
            for (let r = 0; r < numRows; r++) {
              const srcRow = data[row - 1 + r] || [];
              const slice = [];
              for (let c = 0; c < numCols; c++) slice.push(srcRow[col - 1 + c]);
              out.push(slice);
            }
            return out;
          },
          setValues: (vals) => {
            for (let r = 0; r < vals.length; r++) {
              if (!data[row - 1 + r]) data[row - 1 + r] = [];
              for (let c = 0; c < vals[r].length; c++) {
                data[row - 1 + r][col - 1 + c] = vals[r][c];
              }
            }
          }
        }),
        appendRow: (rowArr) => { data.push(rowArr.slice()); }
      };
    }

    const personnelSheet = makeMockSheet('Personnel', personnelRows);
    const dedicatedSheet = makeMockSheet('Resp_Test_srv999', dedicatedRows);
    const mockSs = {
      getSheets: () => [personnelSheet, dedicatedSheet],
      getSheetByName: (n) => (n === 'Personnel' ? personnelSheet : (n === 'Resp_Test_srv999' ? dedicatedSheet : null))
    };

    const gasSandbox = {
      Logger: { log: () => {} },
      CacheService: {
        getScriptCache: () => ({ get: () => null, put: () => {} })
      },
      LockService: {
        getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} })
      },
      ContentService: {
        MimeType: { JSON: 'application/json' },
        createTextOutput: (txt) => ({
          _text: txt,
          setMimeType() { return this; },
          getContent() { return this._text; }
        })
      },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (k) => propStore[k] || null,
          setProperty: (k, v) => { propStore[k] = String(v); }
        })
      },
      SpreadsheetApp: {
        getActiveSpreadsheet: () => mockSs
      }
    };
    vm.createContext(gasSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8'), gasSandbox);
    gasSandbox.ensureDatabaseInitialized_ = () => {};

    // 12a. Reject unknown doPost action
    const unknownResObj = gasSandbox.doPost({
      postData: {
        contents: JSON.stringify({
          syncToken: 'ci-secret-token',
          action: 'TOTALLY_BOGUS_ACTION',
          deviceId: 'ci-dev'
        })
      }
    });
    const unknownRes = JSON.parse(unknownResObj.getContent());
    assert.strictEqual(unknownRes.ok, false, 'Unknown doPost action must return ok: false');
    assert(/unknown|unsupported/i.test(String(unknownRes.error || '')), 'Error message should explain unknown action');

    // 12b. readAnswersFromDedicatedSheet_ starts at c=9 (skips Col 9 Administered Language)
    const parsedAnswers = gasSandbox.readAnswersFromDedicatedSheet_(mockSs, 'srv999', 'resp_ded_1');
    assert(parsedAnswers && typeof parsedAnswers === 'object');
    assert.strictEqual(parsedAnswers.q_county, 'Nakuru', 'Col 10 (index 9) must be parsed as q_county');
    assert.strictEqual(parsedAnswers.q_2, '42', 'Col 11 (index 10) must be parsed as q_2');
    assert(!Object.values(parsedAnswers).includes('sw'), 'Col 9 (index 8, Administered Language) must be skipped');

    // 12c. UPSERT_PERSONNEL self-update role lock for non-admin
    gasSandbox.upsertPersonnelRow_({
      id: 'enum_01',
      fullName: 'Jane Updated',
      role: 'admin',
      county: 'Nakuru',
      phone: '0799',
      assignedSurveys: ['srv_a', 'srv_secret'],
      active: false,
      pinCode: '5678'
    }, false);
    assert.strictEqual(personnelRows[1][1], 'Jane Updated', 'Non-privileged fullName update should succeed');
    assert.strictEqual(personnelRows[1][2], 'enumerator', 'Non-admin self-update must NOT escalate role to admin');
    assert.strictEqual(personnelRows[1][8], 'srv_a', 'Non-admin self-update must NOT modify assignedSurveys');
    assert.strictEqual(personnelRows[1][9], 'Active', 'Non-admin self-update must NOT modify Status');
  });

  // 13. (a) Performance benchmark: AEStats.moransI at N=1,000 completes in <250ms
  await test('AEStats.moransI at N=1,000 completes in <250ms', () => {
    const points = new Array(1000);
    for (let i = 0; i < 1000; i++) {
      points[i] = {
        lat: -1.3 + (i % 50) * 0.04,
        lng: 36.7 + Math.floor(i / 50) * 0.04,
        value: 50 + ((i * 17) % 200)
      };
    }
    const t0 = process.hrtime.bigint();
    const res = AEStats.moransI(points);
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
    assert(!res.error, `moransI returned unexpected error: ${res && res.error}`);
    assert(Number.isFinite(res.moransI), 'moransI must return a finite Moran I statistic');
    assert.strictEqual(res.sampled, true, 'moransI at N=1,000 should use deterministic stride sampling');
    assert.strictEqual(res.totalPoints, 1000, 'moransI must preserve totalPoints=1000');
    assert(elapsedMs < 250, `moransI at N=1,000 took ${elapsedMs.toFixed(1)}ms (budget <250ms)`);
    console.log(`    [bench] AEStats.moransI(N=1000): ${elapsedMs.toFixed(2)}ms (sampled=${res.sampled}, n=${res.n}, totalPoints=${res.totalPoints})`);
  });

  // 14. (b) Performance benchmark: computeDataHygiene at N=1,000 completes in <100ms
  await test('computeDataHygiene at N=1,000 completes in <100ms', () => {
    const bigResponses = new Array(1000);
    for (let i = 0; i < 1000; i++) {
      bigResponses[i] = {
        id: `hyg_${i}`,
        surveyId: 's_ci',
        enumerator: 'EnumOne',
        submittedAt: now,
        durationSeconds: 150 + (i % 60),
        answers: {
          q_reg: i % 2 === 0 ? 'Nakuru' : 'Kisumu',
          q_yield: 95 + (i % 20),
          q_fb: i % 50 === 0
            ? 'Repeated feedback sentence about seed quality and dispatch timing'
            : `Unique field observation number ${i} from farmer plot ${i % 97}`
        }
      };
    }
    const t0 = process.hrtime.bigint();
    const hygiene = AEAnalytics.computeDataHygiene(survey, bigResponses);
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
    assert(hygiene && Array.isArray(hygiene.nearDuplicates), 'computeDataHygiene must return hygiene buckets');
    assert(hygiene.nearDuplicates.length >= 1, 'computeDataHygiene should still detect near-duplicates');
    assert(elapsedMs < 100, `computeDataHygiene at N=1,000 took ${elapsedMs.toFixed(1)}ms (budget <100ms)`);
    console.log(`    [bench] computeDataHygiene(N=1000): ${elapsedMs.toFixed(2)}ms`);
  });

  // 15. (c) submitResponsesBatch persists N records in 1 saveToLocalStorage call
  await test('submitResponsesBatch persists N records in 1 saveToLocalStorage call', () => {
    const dbStorage = {};
    const dbSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      localStorage: {
        getItem: (k) => (k in dbStorage ? dbStorage[k] : null),
        setItem: (k, v) => { dbStorage[k] = String(v); },
        removeItem: (k) => { delete dbStorage[k]; }
      },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/index.html', search: '' }
    };
    dbSandbox.window = dbSandbox;
    vm.createContext(dbSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8'), dbSandbox);

    const store = dbSandbox.window.aeStore;
    store.settings.gasWebAppUrl = 'https://script.google.com/macros/s/ci-test/exec';
    store.upsertSurvey({
      id: 'srv_batch',
      title: 'Batch Import Survey',
      pages: [{ id: 'p1', title: 'P1', questions: [{ id: 'q1', type: 'short_text', title: 'Name' }] }]
    }, false);

    let saveCalls = 0;
    let lastSaveOpts = null;
    const origSave = store.saveToLocalStorage.bind(store);
    store.saveToLocalStorage = (opts) => {
      saveCalls++;
      lastSaveOpts = opts;
      return origSave(opts);
    };

    let syncTriggers = 0;
    store.triggerBackgroundSyncNow = () => { syncTriggers++; };

    const N = 25;
    const batch = Array.from({ length: N }, (_, i) => ({
      id: `resp_batch_${i}`,
      surveyId: 'srv_batch',
      enumerator: 'BatchEnum',
      durationSec: 60,
      answers: { q1: `Farmer ${i}` }
    }));

    const inserted = store.submitResponsesBatch(batch);
    assert.strictEqual(inserted.length, N, 'submitResponsesBatch must insert all N records');
    assert.strictEqual(saveCalls, 1, `Expected 1 saveToLocalStorage call, got ${saveCalls}`);
    assert.strictEqual(syncTriggers, 1, `Expected 1 triggerBackgroundSyncNow call, got ${syncTriggers}`);
    assert(lastSaveOpts && Array.isArray(lastSaveOpts.stores) && lastSaveOpts.stores.includes('responses') && lastSaveOpts.stores.includes('syncQueue'),
      'submitResponsesBatch should scope saveToLocalStorage to responses and syncQueue');
    assert.strictEqual(store.responses.filter((r) => r.surveyId === 'srv_batch').length, N);
  });

  // 16. (d) AECollector.computeResponseScore matches AEAnalytics.computeResponseScore
  await test('AECollector.computeResponseScore matches AEAnalytics.computeResponseScore', () => {
    const scoredSurvey = {
      id: 's_score_parity',
      title: 'Scoring Parity',
      scoring: {
        enabled: true,
        tiers: [
          { label: 'Gold', minPct: 80 },
          { label: 'Silver', minPct: 50 },
          { label: 'Bronze', minPct: 0 }
        ]
      },
      pages: [{
        id: 'p1',
        title: 'P1',
        questions: [
          { id: 'q_mc', type: 'multiple_choice', title: 'MC', options: ['A', 'B'], optionPoints: { A: 10, B: 4 } },
          { id: 'q_cb', type: 'checkboxes', title: 'CB', options: ['X', 'Y', 'Z'], optionPoints: { X: 5, Y: 5, Z: 0 } }
        ]
      }]
    };
    const cases = [
      { q_mc: 'A', q_cb: ['X', 'Y'] },
      { q_mc: 'B', q_cb: ['X'] },
      { q_mc: 'B', q_cb: [] },
      {}
    ];
    cases.forEach((ans, idx) => {
      const aScore = AEAnalytics.computeResponseScore(scoredSurvey, ans);
      const cScore = AECollector.computeResponseScore(scoredSurvey, ans);
      assert.deepStrictEqual(cScore, aScore, `Score mismatch on case #${idx}`);
    });
    const disabledSurvey = Object.assign({}, scoredSurvey, { scoring: { enabled: false } });
    assert.strictEqual(AECollector.computeResponseScore(disabledSurvey, cases[0]), null);
    assert.strictEqual(AEAnalytics.computeResponseScore(disabledSurvey, cases[0]), null);
  });

  // 17. (e) report-export.js buildBlankQuestionnaireHTML nested translations & _computeQuestionBreakdown matrix objects
  await test('report-export.js renders nested translations[lang].questions[q.id] and handles matrix object answers', () => {
    const bilingualSurvey = {
      id: 's_bi',
      title: 'Bilingual Survey',
      pages: [{
        id: 'p_main',
        title: 'Main Section',
        questions: [
          { id: 'q_crop', type: 'multiple_choice', title: 'Primary Crop', options: ['Maize', 'Beans'] },
          { id: 'q_mat', type: 'matrix', title: 'Service Rating', rows: ['Seeds', 'Delivery'], columns: ['Poor', 'Good', 'Excellent'] }
        ]
      }],
      translations: {
        sw: {
          title: 'Utafiti wa Wakulima',
          pages: { p_main: { title: 'Sehemu Kuu' } },
          questions: {
            q_crop: { title: 'Zao Kuu', options: ['Mahindi', 'Maharagwe'] },
            q_mat: { title: 'Kiwango cha Huduma', rows: ['Mbegu', 'Usafirishaji'], columns: ['Mbaya', 'Nzuri', 'Bora Sana'] }
          }
        }
      }
    };

    const blankSw = AEReportExport.buildBlankQuestionnaireHTML(bilingualSurvey, { lang: 'sw' });
    assert(blankSw.includes('Sehemu Kuu'), 'Swahili page title must be rendered from translations.sw.pages[p.id]');
    assert(blankSw.includes('Zao Kuu'), 'Swahili question title must be rendered from translations.sw.questions[q.id]');
    assert(blankSw.includes('Mahindi') && blankSw.includes('Maharagwe'), 'Swahili options must be rendered');
    assert(blankSw.includes('Mbegu') && blankSw.includes('Bora Sana'), 'Swahili matrix rows/columns must be rendered');

    const matrixResponses = [
      { id: 'm1', surveyId: 's_bi', enumerator: 'A', submittedAt: now, answers: { q_crop: 'Maize', q_mat: { Seeds: 'Good', Delivery: 'Excellent' } } },
      { id: 'm2', surveyId: 's_bi', enumerator: 'B', submittedAt: now, answers: { q_crop: 'Beans', q_mat: { Seeds: 'Good', Delivery: 'Poor' } } },
      { id: 'm3', surveyId: 's_bi', enumerator: 'C', submittedAt: now, answers: { q_crop: 'Maize', q_mat: {} } }
    ];
    const execHtml = AEReportExport.buildExecutiveReportHTML(bilingualSurvey, matrixResponses, {});
    assert(execHtml.includes('Seeds: Good'), 'Executive report must render matrix row:col breakdown (Seeds: Good)');
    assert(execHtml.includes('Delivery: Excellent'), 'Executive report must render matrix row:col breakdown (Delivery: Excellent)');
    assert(!execHtml.includes('[object Object]'), 'Matrix answers must never stringify as [object Object]');
  });

  // 18. (f) Code.gs calls SpreadsheetApp.flush() before lock.releaseLock() and gates doGet?action=migrate with ScriptLock + admin check
  await test('Code.gs flushes before releaseLock and gates doGet?action=migrate with ScriptLock + admin check', () => {
    const propStore = { AE_SYNC_TOKEN: 'ci-secret-token' };
    const events = [];
    const mockSs = { getSheets: () => [], getSheetByName: () => null };
    const gasSandbox = {
      Logger: { log: () => {} },
      CacheService: { getScriptCache: () => ({ get: () => null, put: () => {} }) },
      LockService: {
        getScriptLock: () => ({
          waitLock: () => { events.push('waitLock'); },
          releaseLock: () => { events.push('releaseLock'); }
        })
      },
      ContentService: {
        MimeType: { JSON: 'application/json' },
        createTextOutput: (txt) => ({
          _text: txt,
          setMimeType() { return this; },
          getContent() { return this._text; }
        })
      },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (k) => propStore[k] || null,
          setProperty: (k, v) => { propStore[k] = String(v); }
        })
      },
      SpreadsheetApp: {
        getActiveSpreadsheet: () => mockSs,
        flush: () => { events.push('flush'); }
      }
    };
    vm.createContext(gasSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8'), gasSandbox);
    gasSandbox.ensureDatabaseInitialized_ = () => {};
    gasSandbox.migrateResponsesSheetLayout_ = () => ({ migrated: 0 });
    gasSandbox.bumpDbVersion_ = () => {};

    // 18a. doPost flushes before releaseLock
    events.length = 0;
    gasSandbox.doPost({
      postData: {
        contents: JSON.stringify({ syncToken: 'ci-secret-token', action: 'UNKNOWN_CHECK', deviceId: 'ci-dev' })
      }
    });
    const postFlushIdx = events.indexOf('flush');
    const postReleaseIdx = events.indexOf('releaseLock');
    assert(postFlushIdx !== -1 && postReleaseIdx !== -1 && postFlushIdx < postReleaseIdx,
      `doPost must call SpreadsheetApp.flush() before releaseLock() (events=${JSON.stringify(events)})`);

    // 18b. doGet?action=migrate rejects unauthorized caller without acquiring ScriptLock
    events.length = 0;
    const unauthMigrate = JSON.parse(gasSandbox.doGet({
      parameter: { action: 'migrate', syncToken: 'ci-secret-token', callerId: 'ENUM-99' }
    }).getContent());
    assert.strictEqual(unauthMigrate.ok, false, 'Unauthorized migrate must fail');
    assert(/unauthorized|admin/i.test(String(unauthMigrate.error || '')), 'Unauthorized migrate must return admin error');
    assert(!events.includes('waitLock'), 'Unauthorized migrate must not acquire ScriptLock');

    // 18c. doGet?action=migrate with valid admin syncToken + callerId acquires ScriptLock and flushes before releaseLock
    events.length = 0;
    const authMigrate = JSON.parse(gasSandbox.doGet({
      parameter: { action: 'migrate', syncToken: 'ci-secret-token', callerId: 'ADM-01' }
    }).getContent());
    assert.strictEqual(authMigrate.ok, true, 'Authorized migrate must succeed');
    const migWaitIdx = events.indexOf('waitLock');
    const migFlushIdx = events.indexOf('flush');
    const migReleaseIdx = events.indexOf('releaseLock');
    assert(migWaitIdx !== -1 && migFlushIdx > migWaitIdx && migReleaseIdx > migFlushIdx,
      `Authorized migrate must waitLock -> flush -> releaseLock (events=${JSON.stringify(events)})`);
  });

  // 19. (g) field-app.js uppercase SUBMIT_RESPONSE/DELETE_SURVEY fallback & ?prefill_/?utm_ parsing
  await test('field-app.js handles uppercase SUBMIT_RESPONSE/DELETE_SURVEY fallback and ?prefill_/?utm_ parsing', () => {
    const fieldSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise, URLSearchParams,
      setTimeout: () => 0,
      clearTimeout: () => {},
      document: { addEventListener: () => {}, getElementById: () => null },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: {
        origin: 'https://ae-survey.pages.dev',
        pathname: '/field.html',
        search: '?survey=s_ci&utm_source=sms&utm_medium=field&utm_campaign=q4_launch&prefill_q_reg=Nakuru'
      },
      aeStore: {
        getQuestionsForSurvey: (s) => (s.pages || []).flatMap((p) => p.questions || []),
        isEffectivelyOnline: () => true,
        syncQueue: [
          { id: 'q1', action: 'SUBMIT_RESPONSE', recordId: 'r_queued_1', title: 'Resp 1' },
          { id: 'q2', action: 'DELETE_SURVEY', recordId: 's_del_1', title: 'Deleted Survey' }
        ],
        responses: [
          { id: 'r_queued_1', surveyTitle: 'S1', syncStatus: 'queued', submittedAt: now },
          { id: 'r_orphan_2', surveyTitle: 'S1', syncStatus: 'queued', submittedAt: now }
        ]
      }
    };
    fieldSandbox.window = fieldSandbox;
    vm.createContext(fieldSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/field-app.js'), 'utf8'), fieldSandbox);

    const app = fieldSandbox.window.AEFieldApp;
    const pending = app.getPendingSyncItems();
    const delItem = pending.find((i) => i.recordId === 's_del_1');
    const orphanItem = pending.find((i) => i.recordId === 'r_orphan_2');
    const dupCount = pending.filter((i) => i.recordId === 'r_queued_1').length;
    assert(delItem && delItem.kind === 'deleted_survey', 'DELETE_SURVEY queue item must map to kind=deleted_survey');
    assert.strictEqual(dupCount, 1, 'SUBMIT_RESPONSE queue item must deduplicate matching queued response');
    assert(orphanItem && orphanItem.action === 'SUBMIT_RESPONSE', 'Orphan unsynced response must default to uppercase SUBMIT_RESPONSE');

    app.draftAnswers = {};
    const utm = app.parseCampaignAndPrefillParams(survey);
    assert.strictEqual(utm.source, 'sms');
    assert.strictEqual(utm.medium, 'field');
    assert.strictEqual(utm.campaign, 'q4_launch');
    assert.strictEqual(app.draftAnswers.q_reg, 'Nakuru');
  });

  // Helper: load js/app.js in an isolated VM context for External Dataset Importer tests
  function createAppSandbox(mockStore) {
    const appStorage = {};
    const appSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise, URLSearchParams,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      document: { addEventListener: () => {}, getElementById: () => null },
      localStorage: {
        getItem: (k) => (k in appStorage ? appStorage[k] : null),
        setItem: (k, v) => { appStorage[k] = String(v); },
        removeItem: (k) => { delete appStorage[k]; }
      },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/index.html', search: '' },
      aeStore: mockStore || global.aeStore
    };
    appSandbox.window = appSandbox;
    vm.createContext(appSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), appSandbox);
    return appSandbox.window.AEApp;
  }

  // 20. (a) External Dataset Importer: parseCsvText delimiter auto-detection & parseExternalDatasetText JSON parsing
  await test('parseCsvText auto-detects semicolon & tab delimiters and parseExternalDatasetText parses JSON arrays', () => {
    const app = createAppSandbox();
    const plain = (v) => JSON.parse(JSON.stringify(v));

    // Semicolon-delimited CSV (European Excel / Kobo export)
    const semiRows = plain(app.parseCsvText('County;Yield_Kg;Crops\nNakuru;1200;"Maize; Beans"\nKisumu;950;"Sorghum; Millet"'));
    assert.strictEqual(semiRows.length, 3, 'Semicolon CSV must parse header + 2 data rows');
    assert.deepStrictEqual(semiRows[0], ['County', 'Yield_Kg', 'Crops']);
    assert.deepStrictEqual(semiRows[1], ['Nakuru', '1200', 'Maize; Beans']);

    // Tab-delimited TSV
    const tsvRows = plain(app.parseCsvText('County\tYield_Kg\tEnumerator\nUasin Gishu\t1450\tAlice\nMeru\t880\tBob'));
    assert.strictEqual(tsvRows.length, 3, 'Tab TSV must parse header + 2 data rows');
    assert.deepStrictEqual(tsvRows[0], ['County', 'Yield_Kg', 'Enumerator']);
    assert.deepStrictEqual(tsvRows[1], ['Uasin Gishu', '1450', 'Alice']);

    // JSON array of objects
    const jsonArr = JSON.stringify([
      { County: 'Nakuru', Yield: 1200, Crops: ['Maize', 'Beans'] },
      { County: 'Kisumu', Yield: 950, Crops: ['Sorghum'], Notes: 'Good rains' }
    ]);
    const parsedJson = plain(app.parseExternalDatasetText(jsonArr, 'field_export.json'));
    assert.strictEqual(parsedJson.format, 'json');
    assert.deepStrictEqual(parsedJson.headers, ['County', 'Yield', 'Crops', 'Notes']);
    assert.strictEqual(parsedJson.rows.length, 2);
    assert.strictEqual(parsedJson.rows[0][2], 'Maize; Beans', 'JSON array cell values should serialize cleanly');
    assert.strictEqual(parsedJson.rows[1][3], 'Good rains');

    // JSON wrapper object ({ data: [...] })
    const wrapped = plain(app.parseExternalDatasetText(JSON.stringify({ data: [{ A: 1, B: 'x' }] }), 'wrapped.json'));
    assert.strictEqual(wrapped.format, 'json');
    assert.deepStrictEqual(wrapped.headers, ['A', 'B']);
    assert.deepStrictEqual(wrapped.rows, [['1', 'x']]);
  });

  // 21. (b) External Dataset Importer: inferSurveySchemaFromDataset type inference
  await test('inferSurveySchemaFromDataset infers number_yield, checkboxes, multiple_choice, date_time, and long_text', () => {
    const app = createAppSandbox();
    const headers = [
      'Enumerator',
      'Submitted At',
      'Yield (kg)',
      'Crops Grown',
      'County',
      'Planting Date',
      'Farmer Feedback'
    ];
    const rows = [
      ['Alice', '15/03/2026', 'KES 1,200', 'Maize; Beans', 'Nakuru', '01/03/2026', 'The certified seed germinated very evenly across all three plots and resisted the dry spell during week four of growth.'],
      ['Bob', '16/03/2026', 'KES 1,450', 'Maize; Sorghum', 'Kisumu', '02/03/2026', 'Delivery arrived two days late at the agro-dealer depot, so we had to delay top-dressing until the second rain shower.'],
      ['Carol', '17/03/2026', 'KES 980', 'Beans; Millet', 'Nakuru', '03/03/2026', 'Extension officer follow-up was helpful and spacing training significantly improved cob fill compared to last season.'],
      ['Dan', '18/03/2026', 'KES 1,100', 'Maize; Beans; Millet', 'Meru', '04/03/2026', 'Input voucher redemption worked smoothly on mobile phone and fertilizer packaging was clearly labeled in Swahili.']
    ];

    const schema = app.inferSurveySchemaFromDataset('External Field Trial', headers, rows);
    assert.strictEqual(schema.title, 'External Field Trial');
    const byHeader = {};
    schema._inferredColumns.forEach((c) => { byHeader[c.header] = c; });

    assert.strictEqual(byHeader['Enumerator'].type, '__enumerator__');
    assert.strictEqual(byHeader['Submitted At'].type, '__submittedAt__');
    assert.strictEqual(byHeader['Yield (kg)'].type, 'number_yield');
    assert.strictEqual(byHeader['Crops Grown'].type, 'checkboxes');
    assert(Array.isArray(byHeader['Crops Grown'].options) && byHeader['Crops Grown'].options.includes('Maize') && byHeader['Crops Grown'].options.includes('Sorghum'));
    assert.strictEqual(byHeader['County'].type, 'multiple_choice');
    assert(Array.isArray(byHeader['County'].options) && byHeader['County'].options.includes('Nakuru'));
    assert.strictEqual(byHeader['Planting Date'].type, 'date_time');
    assert.strictEqual(byHeader['Farmer Feedback'].type, 'long_text');

    const qTypes = Object.fromEntries(schema.pages[0].questions.map((q) => [q.title, q.type]));
    assert.strictEqual(qTypes['Yield (kg)'], 'number_yield');
    assert.strictEqual(qTypes['Crops Grown'], 'checkboxes');
    assert.strictEqual(qTypes['County'], 'multiple_choice');
    assert.strictEqual(qTypes['Planting Date'], 'date_time');
    assert.strictEqual(qTypes['Farmer Feedback'], 'long_text');
  });

  // 22. (c) External Dataset Importer: coerceImportedValue for checkboxes, currency numbers, and DD/MM/YYYY dates
  await test('coerceImportedValue splits checkboxes, strips KES 1,200 -> 1200, and parses DD/MM/YYYY', () => {
    const app = createAppSandbox();

    assert.deepStrictEqual(Array.from(app.coerceImportedValue('Maize; Beans; Sorghum', 'checkboxes')), ['Maize', 'Beans', 'Sorghum']);
    assert.deepStrictEqual(Array.from(app.coerceImportedValue('Drip | Sprinkler', 'checkboxes')), ['Drip', 'Sprinkler']);
    assert.deepStrictEqual(Array.from(app.coerceImportedValue('A, B, C', 'checkboxes')), ['A', 'B', 'C']);

    assert.strictEqual(app.coerceImportedValue('KES 1,200', 'number_yield'), 1200);
    assert.strictEqual(app.coerceImportedValue('$2,450.50', 'number_yield'), 2450.5);
    assert.strictEqual(app.coerceImportedValue('9', 'nps'), 9);

    assert.strictEqual(app.coerceImportedValue('25/03/2026', 'date_time'), '2026-03-25');
    const submittedIso = app.coerceImportedValue('25/03/2026', '__submittedAt__');
    assert(typeof submittedIso === 'string' && submittedIso.startsWith('2026-03-25T'), `Expected ISO date for __submittedAt__, got ${submittedIso}`);
  });

  // 23. (d) External Dataset Importer: autoMapImportColumns does NOT hijack 'Planting Date' as __submittedAt__
  await test('autoMapImportColumns does not hijack Planting Date as __submittedAt__ and avoids collisions', () => {
    const plantingSurvey = {
      id: 's_plant',
      title: 'Planting Calendar',
      pages: [{
        id: 'p1',
        title: 'P1',
        questions: [
          { id: 'q_plant_date', type: 'date_time', title: 'Planting Date' },
          { id: 'q_harvest_date', type: 'date_time', title: 'Harvest Date' },
          { id: 'q_county', type: 'multiple_choice', title: 'County' }
        ]
      }]
    };
    const mockStore = {
      getSurveyById: (id) => (id === 's_plant' ? plantingSurvey : null),
      getQuestionsForSurvey: (s) => (s.pages || []).flatMap((p) => p.questions || [])
    };
    const app = createAppSandbox(mockStore);

    const headers = ['Planting Date', 'Harvest Date', 'County', 'Submitted At'];
    const mapping = app.autoMapImportColumns(headers, 's_plant');

    assert.strictEqual(mapping[0], 'q_plant_date', 'Planting Date must map to q_plant_date, NOT __submittedAt__');
    assert.strictEqual(mapping[1], 'q_harvest_date', 'Harvest Date must map to q_harvest_date');
    assert.strictEqual(mapping[2], 'q_county');
    assert.strictEqual(mapping[3], '__submittedAt__', 'Explicit Submitted At column must map to __submittedAt__');

    // Even when no matching question exists, 'Planting Date' must NOT be hijacked as __submittedAt__
    const headersNoSubmitted = ['Planting Date', 'County'];
    const mappingNoQuestion = app.autoMapImportColumns(headersNoSubmitted, 's_nonexistent');
    assert.notStrictEqual(mappingNoQuestion[0], '__submittedAt__', 'Planting Date must never be hijacked as __submittedAt__');
  });

  // 24. (e) submitResponsesBatch preserves rec.utm before saveToLocalStorage and skips duplicate clientResponseId rows
  await test('submitResponsesBatch preserves rec.utm before saveToLocalStorage and skips duplicate clientResponseId rows', () => {
    const dbStorage = {};
    const dbSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      localStorage: {
        getItem: (k) => (k in dbStorage ? dbStorage[k] : null),
        setItem: (k, v) => { dbStorage[k] = String(v); },
        removeItem: (k) => { delete dbStorage[k]; }
      },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/index.html', search: '' }
    };
    dbSandbox.window = dbSandbox;
    vm.createContext(dbSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8'), dbSandbox);

    const store = dbSandbox.window.aeStore;
    store.settings.gasWebAppUrl = 'https://script.google.com/macros/s/ci-test/exec';
    store.upsertSurvey({
      id: 'srv_imp_dedup',
      title: 'Import Dedup Survey',
      pages: [{ id: 'p1', title: 'P1', questions: [{ id: 'q1', type: 'short_text', title: 'Farmer' }] }]
    }, false);
    store.triggerBackgroundSyncNow = () => {};

    let savedUtmByIdDuringSave = {};
    const origSave = store.saveToLocalStorage.bind(store);
    store.saveToLocalStorage = (opts) => {
      savedUtmByIdDuringSave = {};
      store.responses
        .filter((r) => r.surveyId === 'srv_imp_dedup')
        .forEach((r) => { savedUtmByIdDuringSave[r.clientResponseId] = r.utm ? r.utm.source : null; });
      return origSave(opts);
    };

    const batch1 = [
      {
        clientResponseId: 'resp_imp_hash_001',
        surveyId: 'srv_imp_dedup',
        enumerator: 'Importer',
        utm: { source: 'external_import', medium: 'dataset', campaign: 'q1_trial' },
        answers: { q1: 'Farmer A' }
      },
      {
        clientResponseId: 'resp_imp_hash_002',
        surveyId: 'srv_imp_dedup',
        enumerator: 'Importer',
        utm: { source: 'csv_import', medium: 'file' },
        answers: { q1: 'Farmer B' }
      }
    ];

    const res1 = store.submitResponsesBatch(batch1);
    assert(Array.isArray(res1), 'submitResponsesBatch must remain Array-compatible');
    assert.strictEqual(res1.length, 2);
    assert.strictEqual(res1.count, 2);
    assert.strictEqual(res1.skippedDuplicates, 0);
    assert.strictEqual(savedUtmByIdDuringSave['resp_imp_hash_001'], 'external_import',
      'rec.utm must already be attached on record 1 BEFORE saveToLocalStorage() runs');
    assert.strictEqual(savedUtmByIdDuringSave['resp_imp_hash_002'], 'csv_import',
      'rec.utm must already be attached on record 2 BEFORE saveToLocalStorage() runs');

    // Verify persisted localStorage JSON also contains utm
    const persisted = JSON.parse(dbStorage['ae_sm_responses_v2'] || '[]');
    const persistedRow = persisted.find((r) => r.clientResponseId === 'resp_imp_hash_001');
    assert(persistedRow && persistedRow.utm && persistedRow.utm.source === 'external_import',
      'Persisted localStorage record must retain utm.source');

    // Re-import: 2 duplicates + 1 new row + 1 intra-batch duplicate of the new row
    const batch2 = [
      { clientResponseId: 'resp_imp_hash_001', surveyId: 'srv_imp_dedup', answers: { q1: 'Farmer A' } },
      { clientResponseId: 'resp_imp_hash_002', surveyId: 'srv_imp_dedup', answers: { q1: 'Farmer B' } },
      { clientResponseId: 'resp_imp_hash_003', surveyId: 'srv_imp_dedup', utm: { source: 'external_import' }, answers: { q1: 'Farmer C' } },
      { clientResponseId: 'resp_imp_hash_003', surveyId: 'srv_imp_dedup', utm: { source: 'external_import' }, answers: { q1: 'Farmer C dup' } }
    ];

    const res2 = store.submitResponsesBatch(batch2);
    assert.strictEqual(res2.length, 1, 'Only the 1 unique new record should be inserted on re-import');
    assert.strictEqual(res2.count, 1);
    assert.strictEqual(res2.skippedDuplicates, 3, 'Must report 2 existing + 1 intra-batch skippedDuplicates');
    assert.strictEqual(store.responses.filter((r) => r.surveyId === 'srv_imp_dedup').length, 3);
  });

  // 25. Kobo-inspired Studio Sidebar & New Project Chooser Modal + Public Report isolation
  await test('Studio left rail renders for admins, hides on login/public report, and opens 4-card New Project modal', () => {
    const elements = {
      ae_studio_sidebar: { className: '', innerHTML: '' },
      ae_sidebar_backdrop: { classList: { hidden: true, add() { this.hidden = true; }, remove() { this.hidden = false; } } },
      ae_modal_root: { innerHTML: '' },
      ae_top_header: { innerHTML: '' }
    };
    const appSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise, URLSearchParams, encodeURIComponent,
      setTimeout: () => 0,
      clearTimeout: () => {},
      document: { addEventListener: () => {}, getElementById: (id) => elements[id] || null },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/index.html', search: '' },
      aeStore: {
        surveys: [
          { id: 's1', title: 'Maize Harvest 2026', status: 'Active', pages: [{ questions: [{ id: 'q1' }] }] },
          { id: 's2', title: 'Draft Trial', status: 'Draft', pages: [{ questions: [] }] }
        ],
        responses: [{ id: 'r1', surveyId: 's1', syncStatus: 'synced' }],
        syncQueue: [],
        settings: { lastSyncedAt: '2026-05-01T10:00:00Z' },
        isEffectivelyOnline: () => true,
        getSurveysForUser: () => appSandbox.aeStore.surveys,
        getSurveyById: (id) => appSandbox.aeStore.surveys.find((s) => s.id === id) || null,
        getQuestionsForSurvey: (s) => (s.pages || []).flatMap((p) => p.questions || []),
        getResponsesForSurvey: () => [{ id: 'r1' }]
      }
    };
    appSandbox.window = appSandbox;
    vm.createContext(appSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), appSandbox);
    const app = appSandbox.AEApp;

    app.isPublicReportMode = false;
    app.currentStage = 'dashboard';
    app.statusFilter = 'All';
    app.activeSurveyId = 's1';
    app.showMobileSidebar = false;

    // 1. Admin user gets Kobo left rail
    app.renderStudioSidebar({ id: 'ADM-01', role: 'admin', fullName: 'Moses' });
    assert(elements.ae_studio_sidebar.innerHTML.includes('New project'), 'Admin rail must show New project CTA');
    assert(elements.ae_studio_sidebar.innerHTML.includes('aria-current="page"'), 'Active rail filter must set aria-current="page"');
    assert(elements.ae_studio_sidebar.innerHTML.includes('Maize Harvest 2026'), 'Rail must include active project switcher');

    // 2. Public report mode must hide sidebar completely
    app.isPublicReportMode = true;
    app.renderStudioSidebar({ id: 'ADM-01', role: 'admin', fullName: 'Moses' });
    assert.strictEqual(elements.ae_studio_sidebar.className, 'hidden');
    assert.strictEqual(elements.ae_studio_sidebar.innerHTML, '');

    // 3. Logged-out state must hide sidebar completely
    app.isPublicReportMode = false;
    app.renderStudioSidebar(null);
    assert.strictEqual(elements.ae_studio_sidebar.className, 'hidden');

    // 4. Unified 4-card New Project Chooser modal
    app.showNewProjectModal = true;
    app.renderModals();
    assert(elements.ae_modal_root.innerHTML.includes('aria-labelledby="ae_new_project_modal_title"'), 'Modal must set aria-labelledby');
    assert(elements.ae_modal_root.innerHTML.includes('Build from scratch'), 'Modal must include Build from scratch card');
    assert(elements.ae_modal_root.innerHTML.includes('Import external dataset'), 'Modal must include Import external dataset card');
    app.closeNewProjectChooserModal();
    assert.strictEqual(app.showNewProjectModal, false);
  });

  // 26. Formatted Single Response Export (PDF/Print & Word .doc) + Privacy Guard + Inspector UI
  await test('AEReportExport builds formatted single-response PDF/Word dossiers and enforces public report guard', () => {
    const richSurvey = {
      id: 'srv_single_fmt',
      title: 'Seed Trial Assessment 2026',
      schemaVersion: 2,
      scoring: { enabled: true, tiers: [{ label: 'Gold', minPct: 80 }, { label: 'Standard', minPct: 0 }] },
      pages: [
        {
          id: 'p1',
          title: 'Farmer Profile',
          questions: [
            { id: 'q_reg', type: 'multiple_choice', title: 'Region', options: ['Nakuru', 'Kisumu'], optionPoints: { Nakuru: 10, Kisumu: 5 } },
            { id: 'q_crops', type: 'checkboxes', title: 'Crops grown', options: ['Maize', 'Beans'] },
            { id: 'q_mat', type: 'matrix', title: 'Trait ratings', rows: ['Yield', 'Drought'], columns: ['Good', 'Excellent'] },
            { id: 'q_note', type: 'long_text', title: 'Field notes' }
          ]
        }
      ]
    };
    const richResp = {
      id: 'resp_fmt_001',
      surveyId: 'srv_single_fmt',
      enumerator: 'Grace Wanjiku',
      submittedAt: '2026-05-10T09:30:00Z',
      durationSec: 185,
      syncStatus: 'synced',
      reviewStatus: 'approved',
      reviewNote: 'Verified with weigh slip',
      gps: { lat: -0.3031, lng: 36.08, label: 'Nakuru West' },
      answers: {
        q_reg: 'Nakuru',
        q_crops: ['Maize', 'Beans'],
        q_mat: { Yield: 'Excellent', Drought: 'Good' },
        q_note: 'Strong germination <script>alert(1)</script>'
      },
      editHistory: [
        { editedAt: '2026-05-10T10:00:00Z', questionId: 'q_reg', oldValue: 'Kisumu', newValue: 'Nakuru', editedBy: 'Peter Kamau', reason: 'GPS confirmed' }
      ]
    };

    const html = AEReportExport.buildSingleResponseHTML(richSurvey, richResp, { forWord: false });
    assert(html.includes('Seed Trial Assessment 2026'), 'Formatted response must include survey title');
    assert(html.includes('resp_fmt_001'), 'Formatted response must include record ID');
    assert(html.includes('Grace Wanjiku'), 'Formatted response must include enumerator');
    assert(html.includes('Supervisor Approved'), 'Formatted response must include review status badge');
    assert(html.includes('Verified with weigh slip'), 'Formatted response must include supervisor note');
    assert(html.includes('Nakuru') && html.includes('Maize') && html.includes('Excellent'), 'Formatted response must render choice, checkbox, and matrix answers');
    assert(html.includes('Supervisor Edit Audit Trail'), 'Formatted response must render edit audit trail');
    assert(!html.includes('<script>alert(1)</script>'), 'Formatted response must escape raw HTML/script payloads');

    const wordHtml = AEReportExport.buildSingleResponseHTML(richSurvey, richResp, { forWord: true });
    assert(wordHtml.includes('urn:schemas-microsoft-com:office:word'), 'Word export HTML must include Office Word XML namespace');
    assert(!wordHtml.includes('Print / Save as PDF'), 'Word export HTML must omit browser print toolbar');

    // Privacy guard: public report mode must block single-response exports
    const origPublic = global.AEApp.isPublicReportMode;
    try {
      global.AEApp.isPublicReportMode = true;
      assert.strictEqual(AEReportExport.exportSingleResponsePDF('srv_single_fmt', 'resp_fmt_001'), false);
      assert.strictEqual(AEReportExport.exportSingleResponseWordDoc('srv_single_fmt', 'resp_fmt_001'), false);
    } finally {
      global.AEApp.isPublicReportMode = origPublic;
    }

    // Inspector UI must expose Jump-to-response picker + PDF & Word download buttons
    const origGetQs = global.aeStore.getQuestionsForSurvey;
    global.aeStore.getQuestionsForSurvey = (s) => (s.pages || []).flatMap((p) => p.questions || []);
    try {
      AEAnalytics.individualIndex = 0;
      const inspectorHtml = AEAnalytics.renderIndividualInspector(richSurvey, [richResp]);
      assert(inspectorHtml.includes('exportSingleResponsePDF'), 'Inspector must render PDF download button');
      assert(inspectorHtml.includes('exportSingleResponseWordDoc'), 'Inspector must render Word (.doc) download button');
      assert(inspectorHtml.includes('setIndividualResponseIndex'), 'Inspector must render jump-to-response selector');
    } finally {
      global.aeStore.getQuestionsForSurvey = origGetQs;
    }
  });

  // 27. Multi-device Survey Reset Propagation (resetEpochs + authoritative pullAll pruning + GAS guard)
  await test('Survey reset purges pre-reset responses & outbox items on sending devices while preserving post-reset responses', async () => {
    const dbStorage = {};
    const dbSandbox = {
      console, Date, Math, JSON, Object, Array, Set, Map, RegExp, Error, Promise, performance, URL, URLSearchParams, AbortController, encodeURIComponent,
      setTimeout: () => 0,
      clearTimeout: () => {},
      localStorage: {
        getItem: (k) => (k in dbStorage ? dbStorage[k] : null),
        setItem: (k, v) => { dbStorage[k] = String(v); },
        removeItem: (k) => { delete dbStorage[k]; }
      },
      navigator: { onLine: true, userAgent: 'Node-CI' },
      location: { origin: 'https://ae-survey.pages.dev', pathname: '/field.html', search: '' },
      BroadcastChannel: undefined,
      indexedDB: undefined,
      fetch: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          version: '42',
          serverTime: '2026-05-10T12:00:00.000Z',
          surveys: [{ id: 'srv_reset_me', title: 'Reset Target', status: 'Active', pages: [] }],
          collectors: [],
          responses: [], // Authoritative pullAll: 0 responses remain on server after reset
          personnel: []
        })
      })
    };
    dbSandbox.window = dbSandbox;
    vm.createContext(dbSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8'), dbSandbox);
    const store = dbSandbox.aeStore;
    store.settings.gasWebAppUrl = 'https://script.google.com/macros/s/AKfycbTestDeployment123/exec';
    store.settings.lastDeltaSyncAt = null;
    store.surveys = [
      { id: 'srv_reset_me', title: 'Reset Target', status: 'Active', pages: [] },
      { id: 'srv_other', title: 'Other Survey', status: 'Active', pages: [] }
    ];
    store.responses = [
      { id: 'r_old_synced', clientResponseId: 'r_old_synced', surveyId: 'srv_reset_me', submittedAt: '2026-05-10T09:00:00.000Z', syncStatus: 'synced', answers: { q1: 'old' } },
      { id: 'r_old_queued', clientResponseId: 'r_old_queued', surveyId: 'srv_reset_me', submittedAt: '2026-05-10T09:30:00.000Z', syncStatus: 'queued', answers: { q1: 'old queued' } },
      { id: 'r_new_after', clientResponseId: 'r_new_after', surveyId: 'srv_reset_me', submittedAt: '2026-05-10T11:00:00.000Z', syncStatus: 'queued', answers: { q1: 'fresh post-reset' } },
      { id: 'r_other_srv', clientResponseId: 'r_other_srv', surveyId: 'srv_other', submittedAt: '2026-05-10T08:00:00.000Z', syncStatus: 'synced', answers: { q1: 'untouched' } }
    ];
    store.syncQueue = [
      { action: 'SUBMIT_RESPONSE', recordId: 'r_old_queued', surveyId: 'srv_reset_me', createdAt: '2026-05-10T09:30:00.000Z' },
      { action: 'SUBMIT_RESPONSE', recordId: 'r_new_after', surveyId: 'srv_reset_me', createdAt: '2026-05-10T11:00:00.000Z' }
    ];
    store.runnerDrafts = {
      srv_reset_me: { updatedAt: '2026-05-10T09:15:00.000Z', answers: { q1: 'stale draft' } }
    };

    // 1. applySurveyResetEpochs purges pre-reset synced + queued + queue + draft, keeps post-reset & other survey
    const epochRes = store.applySurveyResetEpochs({ srv_reset_me: '2026-05-10T10:00:00.000Z' });
    assert.strictEqual(epochRes.purgedResponses, 2, 'Must purge both pre-reset synced and pre-reset queued responses');
    assert.strictEqual(epochRes.purgedQueue, 1, 'Must purge pre-reset queued outbox item');
    assert.strictEqual(store.responses.some((r) => r.id === 'r_old_synced'), false);
    assert.strictEqual(store.responses.some((r) => r.id === 'r_old_queued'), false);
    assert.strictEqual(store.responses.some((r) => r.id === 'r_new_after'), true, 'Post-reset response must be preserved');
    assert.strictEqual(store.responses.some((r) => r.id === 'r_other_srv'), true, 'Other survey response must be preserved');
    assert.strictEqual(store.syncQueue.length, 1);
    assert.strictEqual(store.syncQueue[0].recordId, 'r_new_after');
    assert.strictEqual(store.runnerDrafts.srv_reset_me, undefined, 'Stale pre-reset runner draft must be cleared');

    // 2. Even without resetEpochs (older Code.gs), authoritative pullAll drops previously synced local responses missing from server
    store.responses.push({
      id: 'r_ghost_synced',
      clientResponseId: 'r_ghost_synced',
      surveyId: 'srv_reset_me',
      submittedAt: '2026-05-10T11:30:00.000Z',
      syncStatus: 'synced',
      answers: { q1: 'deleted on server' }
    });
    const pullRes = await store.pullFromGoogleSheets({ forceFull: true, reason: 'test_reset_reconcile' });
    assert.strictEqual(pullRes.ok, true);
    assert.strictEqual(store.responses.some((r) => r.id === 'r_ghost_synced'), false, 'pullAll must remove locally synced responses deleted on server');
    assert.strictEqual(store.responses.some((r) => r.id === 'r_new_after'), true, 'pullAll must still keep unsynced post-reset queued response');
  });

  console.log(`\nALL ${passed} REGRESSION TESTS PASSED.`);
})();
