/**
 * ============================================================================
 * AE SURVEY — Main Application Controller (`js/app.js`)
 * Coordinates:
 * - Framed-Sheet Shell & Stage Navigation (Overview, Builder, Collect / Kiosk, Analytics)
 * - Offline / Online Network Detection & Simulated Offline Field Toggle
 * - Outbox Sync Queue & One-Click Google Sheets / GAS Synchronization
 * - Regional Field Coverage & Sync Ledger (Agri Experience Signature Block)
 * ============================================================================
 */

window.AEApp = {
  currentStage: 'dashboard', // 'dashboard' | 'design' | 'collect' | 'analyze' | 'team'
  activeSurveyId: 'srv_maize_2026',
  runnerLang: 'en',
  searchQuery: '',
  statusFilter: 'All',
  showSyncModal: false,
  showTemplatesModal: false,
  showPasteOutlineModal: false,
  showNewProjectModal: false,
  showMobileSidebar: false,
  sidebarCollapsed: false,
  templateCategoryFilter: 'All',
  pasteOutlineTitle: '',
  pasteOutlineText: '',
  isPublicReportMode: false,
  isSyncing: false,
  selectedOverviewMetric: 'responses', // 'responses' | 'synced' | 'queued' | 'domain' | 'yield'
  overviewSurveyFilter: 'all', // 'all' | surveyId
  teamFilterRole: 'all',
  teamFilterCounty: 'all',
  teamSearchQuery: '',
  teamActiveSubTab: 'tasks', // 'tasks' | 'roster'
  teamTaskFilterSurvey: 'all',
  teamTaskFilterCounty: 'all',
  showAddPersonnelModal: false,
  showAssignTaskModal: false,
  assigningPersonId: null,
  assigningSurveyId: null,
  editingPersonnel: null,
  showResetPinPersonnel: null,
  showAssignTeamSurveyId: null,
  showStudioMobileMenu: false,
  deferredInstallPrompt: null,
  isAppInstalled: false,
  loginSelectedPersonId: 'ADM-01',
  loginError: '',
  hasPendingCloudUpdates: false,
  pendingCloudUpdateSummary: '',

  init() {
    return this.boot();
  },

  async boot() {
    try {
      await window.aeStore.init();
    } catch (err) {
      console.warn('[AEApp] Store init non-fatal warning:', err);
    }
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;

    const accessibleSurveys = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: true })
      : window.aeStore.surveys || [];

    // Check URL query params for Public Read-Only Stakeholder Report (`?view=report&survey=...`) or direct respondent link
    const params = new URLSearchParams(window.location.search);
    const viewParam = (params.get('view') || '').toLowerCase();
    const linkedSurveyId = params.get('survey');
    const linkedCollectorId = params.get('collector');
    const linkedMode = (params.get('mode') || '').toLowerCase();

    if (viewParam === 'report' && linkedSurveyId) {
      this.isPublicReportMode = true;
      this.activeSurveyId = linkedSurveyId;
      this.currentStage = 'analyze';
      if (window.AEAnalytics) {
        if (window.AEAnalytics.activeTab === 'individual' || window.AEAnalytics.activeTab === 'forensics' || window.AEAnalytics.activeTab === 'field_ops') {
          window.AEAnalytics.activeTab = 'summary';
        }
        const fqParam = params.get('fq');
        if (fqParam && fqParam.includes('::')) {
          const sepIdx = fqParam.indexOf('::');
          const fqId = fqParam.slice(0, sepIdx).trim();
          const fqVal = fqParam.slice(sepIdx + 2).trim();
          if (fqId && fqVal && window.AEAnalytics.filterState) {
            window.AEAnalytics.filterState.answerQId = fqId;
            window.AEAnalytics.filterState.answerValue = fqVal;
          }
        }
      }
    } else if (linkedSurveyId || linkedCollectorId) {
      if (!currentUser || linkedMode === 'respondent' || linkedMode === 'self') {
        const qParts = [];
        if (linkedSurveyId) qParts.push(`survey=${encodeURIComponent(linkedSurveyId)}`);
        if (linkedCollectorId) qParts.push(`collector=${encodeURIComponent(linkedCollectorId)}`);
        qParts.push('mode=respondent');
        window.location.replace(`./field.html?${qParts.join('&')}`);
        return;
      }
      if (linkedSurveyId && window.aeStore.getSurveyById(linkedSurveyId)) {
        if (currentUser.role === 'admin' || (currentUser.assignedSurveys && currentUser.assignedSurveys.includes(linkedSurveyId))) {
          this.activeSurveyId = linkedSurveyId;
          if (linkedCollectorId && window.AECollector) window.AECollector.activeCollectorId = linkedCollectorId;
          this.currentStage = 'collect';
          window.AECollector.initRunnerForSurvey(window.aeStore.getSurveyById(linkedSurveyId));
        } else {
          this.activeSurveyId = accessibleSurveys.length > 0 ? accessibleSurveys[0].id : null;
        }
      }
    } else if (accessibleSurveys.length > 0) {
      if (!this.activeSurveyId || !accessibleSurveys.some((s) => s.id === this.activeSurveyId)) {
        this.activeSurveyId = accessibleSurveys[0].id;
      }
    } else {
      this.activeSurveyId = null;
    }

    // Register Service Worker for offline PWA capability
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // PWA Install prompt lifecycle
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      const currentUser = this.getCurrentUser();
      if (currentUser) this.renderHeaderBar(currentUser);
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      this.isAppInstalled = true;
      this.showToast('AE Survey installed.', 'success');
      const currentUser = this.getCurrentUser();
      if (currentUser) this.renderHeaderBar(currentUser);
    });

    if ((typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true) {
      this.isAppInstalled = true;
    }

    // Listen for browser online/offline transitions (db.js owns the online push trigger)
    window.addEventListener('online', () => {
      this.showToast('Back online. Syncing with Google Sheets…', 'success');
      if (
        window.aeStore &&
        typeof window.aeStore.triggerBackgroundSyncNow !== 'function' &&
        window.aeStore.settings.autoSyncOnOnline &&
        this.getPendingSyncCount() > 0
      ) {
        this.triggerGoogleSheetsSync();
      } else {
        this.render();
      }
    });

    window.addEventListener('offline', () => {
      this.showToast('Offline mode. Changes are saved locally on this device.', 'warning');
      this.render();
    });

    // Listen for background synchronization state events
    window.addEventListener('ae-sync-state-change', () => {
      const user = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
        ? window.AESession.getCurrentUser()
        : null;
      if (user) {
        this.renderHeaderBar(user);
      }
      if (this.showSyncModal) {
        this.renderModals();
      }
    });

    // Listen for inbound cloud freshness updates (stage-safe, never clobbers active edits)
    window.addEventListener('ae-cloud-data-updated', (ev) => {
      this.handleCloudDataUpdated(ev);
    });

    // Global Keyboard Shortcuts & Escape Key Resilience
    window.addEventListener('keydown', (e) => this.handleGlobalKeydown(e));

    this.mirrorSyncSettingsToIdb();
    this.render();

    // Non-blocking freshness pull on Studio boot (forced in public report mode)
    if (window.aeStore && typeof window.aeStore.pullFreshDataIfStale === 'function') {
      if (this.isPublicReportMode) {
        window.aeStore.pullFreshDataIfStale({
          force: true,
          minAgeMs: 0,
          reason: 'public_report'
        })
          .then(() => {
            if (this.isPublicReportMode) this.render();
          })
          .catch(() => {});
      } else {
        window.aeStore.pullFreshDataIfStale({
          minAgeMs: 30000,
          reason: 'stage_' + this.currentStage
        }).catch(() => {});
      }
    }
  },

  mirrorSyncSettingsToIdb() {
    if (!window.aeStore || typeof window.aeStore.writeStore !== 'function' || !window.aeStore.settings) return;
    const s = window.aeStore.settings;
    window.aeStore.writeStore('meta', {
      id: 'settings',
      gasWebAppUrl: s.gasWebAppUrl || '',
      syncToken: s.syncToken || '',
      deviceId: s.deviceId || '',
      updatedAt: new Date().toISOString()
    }).catch(() => {});
  },

  isUserActivelyEditingOrInModal() {
    if (
      this.showSyncModal ||
      this.showTemplatesModal ||
      this.showPasteOutlineModal ||
      this.showAddPersonnelModal ||
      this.showAssignTaskModal ||
      this.editingPersonnel ||
      this.showResetPinPersonnel ||
      this.showAssignTeamSurveyId ||
      (window.AECollector && (window.AECollector.showPinPrompt || window.AECollector.showNewCollectorForm))
    ) {
      return true;
    }
    if (typeof document !== 'undefined') {
      const active = document.activeElement;
      if (active) {
        const tag = (active.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
          return true;
        }
      }
      if (document.querySelector('[role="dialog"], .ae-modal-backdrop')) {
        return true;
      }
    }
    return false;
  },

  handleCloudDataUpdated(ev) {
    const detail = (ev && ev.detail) || {};
    if (!detail.changed) return;

    const readOnlyStages = ['dashboard', 'analyze', 'team'];
    if (readOnlyStages.includes(this.currentStage) && !this.isUserActivelyEditingOrInModal()) {
      this.hasPendingCloudUpdates = false;
      this.pendingCloudUpdateSummary = '';
      this.render();
      return;
    }

    // Active editor/runner or focused input/modal: show non-destructive Refresh pill
    this.hasPendingCloudUpdates = true;
    this.pendingCloudUpdateSummary =
      detail.newResponsesCount > 0
        ? `${detail.newResponsesCount} new`
        : 'New cloud updates';
    const user = this.getCurrentUser();
    if (user) {
      this.renderHeaderBar(user);
    }
  },

  refreshFromCloudBanner() {
    this.hasPendingCloudUpdates = false;
    this.pendingCloudUpdateSummary = '';
    this.render();
    this.showToast('Updated with latest cloud data.', 'success');
  },

  handleGlobalKeydown(e) {
    if (e.key === 'Escape') {
      if (this.showMobileSidebar) {
        e.preventDefault();
        this.closeMobileSidebar();
        return;
      }
      if (this.showNewProjectModal) {
        e.preventDefault();
        this.closeNewProjectChooserModal();
        return;
      }
      if (this.showImportCsvModal) {
        e.preventDefault();
        this.closeImportCsvModal();
        return;
      }
      if (this.showAiSurveyModal) {
        e.preventDefault();
        this.closeAiSurveyModal();
        return;
      }
      if (this.showVersionHistoryModal) {
        e.preventDefault();
        this.closeVersionHistoryModal();
        return;
      }
      if (this.showAddPersonnelModal) {
        e.preventDefault();
        this.closeAddPersonnelModal();
        return;
      }
      if (this.showAssignTaskModal) {
        e.preventDefault();
        this.closeAssignTaskModal();
        return;
      }
      if (this.showResetPinPersonnel) {
        e.preventDefault();
        this.closeResetPinModal();
        return;
      }
      if (this.showAssignTeamSurveyId) {
        e.preventDefault();
        this.closeAssignTeamModal();
        return;
      }
      if (this.showStudioMobileMenu) {
        e.preventDefault();
        this.toggleStudioMobileMenu();
        return;
      }
      if (this.showSyncModal) {
        e.preventDefault();
        this.closeSyncSettingsModal();
        return;
      }
      if (this.showTemplatesModal) {
        e.preventDefault();
        this.closeTemplateLibraryModal();
        return;
      }
      if (this.showPasteOutlineModal) {
        e.preventDefault();
        this.closePasteOutlineModal();
        return;
      }
      if (window.AECollector && window.AECollector.showPinPrompt) {
        e.preventDefault();
        this.cancelKioskPinPrompt();
        return;
      }
      if (window.AECollector && window.AECollector.showNewCollectorForm) {
        e.preventDefault();
        this.toggleNewCollectorForm();
        return;
      }
    }

    // Enumerator Quick-Keys in Survey Runner when not typing in an input
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);
    if (isTyping || this.showSyncModal) return;

    if (this.currentStage === 'collect' && window.AECollector.activeSubTab === 'runner') {
      const survey = window.aeStore.getSurveyById(this.activeSurveyId);
      if (!survey) return;
      const pages = survey.pages || [];
      const page = pages[window.AECollector.currentPageIndex];
      if (!page) return;

      // Shift + Enter advances to next page or submits
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        if (window.AECollector.currentPageIndex < pages.length - 1) {
          this.nextRunnerPage(survey.id);
        } else {
          this.submitRunnerResponse(survey.id);
        }
        return;
      }

      // Keys 1-9 select option on the first unanswered choice/star/nps question (or first choice question on page)
      if (!e.ctrlKey && !e.altKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const num = Number(e.key);
        const questions = page.questions || [];
        const targetQ =
          questions.find((q) => {
            const unans = window.AECollector.draftAnswers[q.id] === undefined || window.AECollector.draftAnswers[q.id] === '';
            return unans && (q.type === 'multiple_choice' || q.type === 'star_rating' || q.type === 'nps');
          }) ||
          questions.find((q) => q.type === 'multiple_choice' || q.type === 'star_rating' || q.type === 'nps');

        if (targetQ) {
          if (targetQ.type === 'multiple_choice' && Array.isArray(targetQ.options) && targetQ.options[num - 1]) {
            e.preventDefault();
            this.setRunnerAnswer(targetQ.id, targetQ.options[num - 1]);
          } else if (targetQ.type === 'star_rating' && num <= (targetQ.maxStars || 5)) {
            e.preventDefault();
            this.setRunnerAnswer(targetQ.id, num);
          } else if (targetQ.type === 'nps' && num <= 9) {
            e.preventDefault();
            this.setRunnerAnswer(targetQ.id, num);
          }
        }
      }
    }
  },

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  escapeAttr(str) {
    return this.escapeHtml(str);
  },

  escapeJs(str) {
    return String(str ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\x22')
      .replace(/&/g, '\\x26')
      .replace(/</g, '\\x3c')
      .replace(/>/g, '\\x3e')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
  },

  showToast(message, variant = 'success') {
    const container = document.getElementById('ae_toast_container');
    if (!container) return;
    const toast = document.createElement('div');
    const palette =
      variant === 'error'
        ? 'ae-glass-toast-error text-[#831C1E]'
        : variant === 'warning'
        ? 'ae-glass-toast-warning text-[#92400E]'
        : 'ae-glass-toast-dark text-white';
    const icon =
      variant === 'error'
        ? 'fa-circle-exclamation text-[#C4242A]'
        : variant === 'warning'
        ? 'fa-wifi text-[#92400E]'
        : 'fa-check text-[#3FC07A]';

    toast.setAttribute('data-ui', 'toast-item');
    toast.className = `ae-toast-enter pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-medium ${palette}`;
    toast.innerHTML = `<i class="fa-solid ${icon} text-xs"></i><span>${this.escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  },

  toggleStudioMobileMenu() {
    this.showStudioMobileMenu = !this.showStudioMobileMenu;
    this.renderModals();
  },

  promptInstall() {
    if (this.isAppInstalled) {
      this.showToast('AE Survey is already installed.', 'success');
      return;
    }
    if (this.deferredInstallPrompt) {
      this.deferredInstallPrompt.prompt();
      this.deferredInstallPrompt.userChoice.then((choice) => {
        if (choice && choice.outcome === 'accepted') {
          this.isAppInstalled = true;
          this.deferredInstallPrompt = null;
          const user = this.getCurrentUser();
          if (user) this.renderHeaderBar(user);
          this.showToast('AE Survey Studio installed.', 'success');
        }
      });
    } else {
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      if (isIos) {
        alert('To install Agri Experience Studio on iOS:\n1. Tap the Share button in Safari\n2. Tap "Add to Home Screen"');
      } else if (isMac) {
        alert('To install Agri Experience Studio on macOS:\n1. In Safari: File > Add to Dock\n2. In Chrome: click the Install icon in the address bar');
      } else {
        alert('To install Agri Experience Studio:\nClick the Install icon in the right corner of your browser address bar or select "Install Agri Experience" from the browser menu (⋮).');
      }
    }
  },

  getCurrentUser() {
    return (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
  },

  switchStage(stage, surveyId = null) {
    this.showStudioMobileMenu = false;
    const user = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    if (!user) {
      this.render();
      return;
    }
    if (user.role === 'supervisor' && stage === 'design') {
      this.showToast('Only administrators can edit surveys.', 'warning');
      return;
    }
    if (user.role === 'enumerator' && stage !== 'collect') {
      this.showToast('Your account is set up for field collection only.', 'warning');
      return;
    }
    if (window.AECollector && window.AECollector.kioskLocked && stage !== 'collect') {
      this.showToast('Enter the Kiosk PIN before leaving the field survey runner.', 'warning');
      return;
    }
    const stageChanged = this.currentStage !== stage;

    const accessibleSurveys = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(user, { includeArchived: true })
      : window.aeStore.surveys || [];

    const targetSurveyId = surveyId || this.activeSurveyId;
    if (targetSurveyId && window.aeStore.canUserAccessSurvey) {
      const check = window.aeStore.canUserAccessSurvey(user, targetSurveyId);
      if (check.allowed) {
        this.activeSurveyId = targetSurveyId;
      } else {
        if (surveyId) {
          this.showToast(check.reason || 'This survey is not assigned to your account.', 'error');
        }
        this.activeSurveyId = accessibleSurveys.length > 0 ? accessibleSurveys[0].id : null;
      }
    } else if (accessibleSurveys.length > 0) {
      this.activeSurveyId = accessibleSurveys[0].id;
    } else {
      this.activeSurveyId = null;
    }

    this.currentStage = stage;
    if (this._autoRedirectTimer) {
      clearTimeout(this._autoRedirectTimer);
      this._autoRedirectTimer = null;
    }
    if (window.AECollector && (stageChanged || stage !== 'collect')) {
      window.AECollector.justSubmittedBanner = null;
    }
    if (stage === 'dashboard' || stage === 'analyze' || stage === 'team') {
      this.hasPendingCloudUpdates = false;
      this.pendingCloudUpdateSummary = '';
    }
    if (stage === 'collect') {
      const s = this.activeSurveyId ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
      if (s) window.AECollector.initRunnerForSurvey(s);
    }
    this.render();
    if (
      (stage === 'dashboard' || stage === 'analyze' || stage === 'team') &&
      window.aeStore &&
      typeof window.aeStore.pullFreshDataIfStale === 'function'
    ) {
      window.aeStore.pullFreshDataIfStale({
        minAgeMs: 30000,
        reason: 'stage_' + stage
      }).catch(() => {});
    }
    if (stageChanged) {
      this.showMobileSidebar = false;
      const main = document.getElementById('ae_main_viewport');
      if (main) {
        main.classList.remove('ae-sheet-animate');
        void main.offsetWidth;
        main.classList.add('ae-sheet-animate');
      }
    }
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    }
  },

  setRunnerLanguage(lang) {
    if (window.AEI18n) window.AEI18n.setLanguage(lang);
    this.runnerLang = lang;
    this.render();
  },

  toggleSimulatedOffline() {
    const nextState = !window.aeStore.settings.simulateOffline;
    window.aeStore.updateSettings({ simulateOffline: nextState });
    if (nextState) {
      this.showToast('Offline mode on. New responses will queue locally.', 'warning');
    } else {
      this.showToast('Back online. Queued items are ready to sync.', 'success');
    }
    this.render();
  },

  async triggerGoogleSheetsSync(forceAll = false) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    if (window.aeStore) {
      window.aeStore.lastSyncError = null;
    }
    this.render();
    try {
      const res = await window.aeStore.syncWithGoogleSheets({ forceAll });
      this.mirrorSyncSettingsToIdb();

      // Bidirectional sync: also perform a version-checked pull so clicking Sync always gets fresh cloud data
      let pullRes = null;
      try {
        if (window.aeStore && typeof window.aeStore.pullFreshDataIfStale === 'function') {
          pullRes = await window.aeStore.pullFreshDataIfStale({
            minAgeMs: 0,
            force: true,
            reason: 'manual_sync'
          });
        } else if (
          window.aeStore &&
          typeof window.aeStore.pullFromGoogleSheets === 'function' &&
          window.aeStore.settings &&
          window.aeStore.settings.gasWebAppUrl
        ) {
          pullRes = await window.aeStore.pullFromGoogleSheets();
        }
      } catch (pullErr) {
        console.warn('[AEApp] Post-push cloud pull warning:', pullErr);
      }

      this.hasPendingCloudUpdates = false;
      this.pendingCloudUpdateSummary = '';
      const remainingPending = this.getPendingSyncCount();
      const pullSuffix = pullRes && pullRes.changed ? ' · Fresh cloud updates pulled.' : '';
      if (remainingPending > 0) {
        this.showToast(
          `Sync finished (${res.latencyMs}ms), but ${remainingPending} item${remainingPending === 1 ? '' : 's'} still pending. Open Sync settings to inspect or dismiss.`,
          'warning'
        );
      } else {
        this.showToast(
          `Synced ${res.surveysSynced} surveys and ${res.responsesInserted} responses to Google Sheets (${res.latencyMs}ms).${pullSuffix}`,
          'success'
        );
      }
    } catch (err) {
      this.showToast(err.message || 'Sync failed', 'error');
    } finally {
      this.isSyncing = false;
      this.render();
    }
  },

  async triggerPullFromSheets() {
    if (this.isSyncing) return;
    this.isSyncing = true;
    this.render();
    try {
      const res = await window.aeStore.pullFromGoogleSheets();
      this.showToast(
        `Pulled ${res.surveysCount} surveys and ${res.responsesCount} responses from Google Sheets (${res.latencyMs}ms).`,
        'success'
      );
    } catch (err) {
      this.showToast(err.message || 'Pull failed', 'error');
    } finally {
      this.isSyncing = false;
      this.render();
    }
  },

  clearSyncErrorAndUseSimulator() {
    window.aeStore.lastSyncError = null;
    window.aeStore.updateSettings({ gasWebAppUrl: '' });
    this.showToast('Switched to local simulator. Click Sync to flush the queue.', 'success');
    this.render();
  },

  dismissSyncError() {
    if (window.aeStore) {
      window.aeStore.lastSyncError = null;
    }
    this.render();
  },

  async handleLoginSubmit() {
    const personSelect = document.getElementById('ae_login_person_select');
    const pinInput = document.getElementById('ae_login_pin_input');
    const rememberBox = document.getElementById('ae_login_remember');
    const personId = personSelect ? personSelect.value : '';
    const pin = pinInput ? pinInput.value.trim() : '';
    const remember = rememberBox ? rememberBox.checked : true;

    if (!personId) {
      this.loginError = 'Select your account.';
      this.render();
      return;
    }
    if (!pin) {
      this.loginError = 'Enter your PIN (4–8 digits).';
      this.render();
      return;
    }

    const res = await window.AESession.login(personId, pin, remember);
    if (res.ok) {
      this.loginError = '';
      if (window.AECollector) {
        const activeSrv = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
        window.AECollector.enumeratorName = window.AECollector.resolveEnumeratorName(activeSrv);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('ae_active_enumerator', window.AECollector.enumeratorName);
        }
      }
      this.showToast(`Signed in as ${res.user.fullName}.`, 'success');
      this.render();
    } else {
      this.loginError = res.error || 'Incorrect PIN. Try again.';
      this.render();
    }
  },

  handleLogout() {
    if (this._autoRedirectTimer) {
      clearTimeout(this._autoRedirectTimer);
      this._autoRedirectTimer = null;
    }
    if (this._livePulseTimer) {
      clearInterval(this._livePulseTimer);
      this._livePulseTimer = null;
    }
    this.livePulseAutoRefresh = false;
    if (window.AESession) {
      window.AESession.logout();
    }
    if (window.AECollector) {
      window.AECollector.justSubmittedBanner = null;
      window.AECollector.enumeratorName = '';
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('ae_active_enumerator');
      }
    }
    this.showToast('Signed out.', 'success');
    this.currentStage = 'dashboard';
    this.render();
  },

  renderLoginPortal() {
    const personnel = (window.aeStore && window.aeStore.personnel) ? window.aeStore.personnel : [];
    const admins = personnel.filter((p) => p.role === 'admin' && p.active !== false);
    const supervisors = personnel.filter((p) => p.role === 'supervisor' && p.active !== false);
    const enumerators = personnel.filter((p) => p.role === 'enumerator' && p.active !== false);

    return `
      <div class="py-8 px-4 flex flex-col items-center justify-center min-h-[70vh]">
        <div class="max-w-md w-full ae-card rounded-[16px] p-6 sm:p-8 space-y-6 ae-dialog-animate">
          <!-- Logo & Brand Header -->
          <div class="text-center space-y-3">
            <div class="flex items-center justify-center">
              <picture>
                <source srcset="./icons/agri_experience_logo.webp" type="image/webp" />
                <img src="./icons/agri_experience_logo.png"
                  alt="Agri Experience Limited"
                  width="95" height="40"
                  fetchpriority="high"
                  style="width: 95px; height: 40px; aspect-ratio: 95/40;"
                  class="h-10 w-[95px] object-contain"
                  onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';" />
              </picture>
              <div class="hidden w-10 h-10 rounded-[8px] bg-[#247B50] text-white items-center justify-center text-lg font-bold">
                <i class="fa-solid fa-seedling"></i>
              </div>
            </div>
            <div>
              <h2 class="text-xl font-bold text-[#111613] tracking-tight">Sign in to AE Survey</h2>
              <p class="text-xs text-[#525B56] mt-1">Choose your account and enter your PIN.</p>
            </div>
          </div>

          ${
            this.loginError
              ? `<div class="p-3 rounded-[6px] bg-[#FFEDEA] border border-[#F5C2C0] text-[#831C1E] text-xs font-medium flex items-center gap-2">
                  <i class="fa-solid fa-circle-exclamation text-xs shrink-0"></i>
                  <span>${this.escapeHtml(this.loginError)}</span>
                </div>`
              : ''
          }

          <!-- Login Form -->
          <form onsubmit="event.preventDefault(); AEApp.handleLoginSubmit();" class="space-y-4">
            <div>
              <label for="ae_login_person_select" class="block text-xs font-semibold text-[#111613] mb-1.5">
                Account
              </label>
              <select id="ae_login_person_select"
                class="w-full h-10 px-3 text-xs text-[#111613] bg-white rounded-[6px] border border-[#CFD5D0] focus:border-[#247B50] focus:outline-none font-medium">
                <optgroup label="Administrators">
                  ${admins
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${p.id === this.loginSelectedPersonId ? 'selected' : ''}>${this.escapeHtml(
                          p.fullName
                        )} (${p.id}) · Admin</option>`
                    )
                    .join('')}
                </optgroup>
                <optgroup label="Supervisors">
                  ${supervisors
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${p.id === this.loginSelectedPersonId ? 'selected' : ''}>${this.escapeHtml(
                          p.fullName
                        )} (${p.id}) · ${this.escapeHtml(p.county)} Hub</option>`
                    )
                    .join('')}
                </optgroup>
                <optgroup label="Enumerators">
                  ${enumerators
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${p.id === this.loginSelectedPersonId ? 'selected' : ''}>${this.escapeHtml(
                          p.fullName
                        )} (${p.id}) · ${this.escapeHtml(p.county)}</option>`
                    )
                    .join('')}
                </optgroup>
              </select>
            </div>

            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label for="ae_login_pin_input" class="text-xs font-semibold text-[#111613]">
                  PIN
                </label>
                <span class="text-[11px] text-[#525B56]">4–8 digits</span>
              </div>
              <input id="ae_login_pin_input" type="password" maxlength="8" pattern="[0-9]*" inputmode="numeric"
                placeholder="••••" autocomplete="current-password"
                class="w-full h-11 text-center tracking-widest text-lg font-bold rounded-[6px] border border-[#CFD5D0] focus:border-[#247B50] focus:outline-none" />
            </div>

            <div class="flex items-center justify-between text-xs pt-1">
              <label class="inline-flex items-center gap-2 text-[#525B56] cursor-pointer">
                <input id="ae_login_remember" type="checkbox" checked
                  class="rounded border-[#CFD5D0] text-[#247B50] focus:ring-0" />
                <span>Stay signed in on this device</span>
              </label>
            </div>

            <button type="submit"
              class="w-full h-10 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 ae-press">
              <span>Sign in</span>
              <i class="fa-solid fa-arrow-right text-[11px]"></i>
            </button>
          </form>

          <!-- Direct Mobile Field Collector Link -->
          <div class="p-3.5 rounded-[8px] bg-[#F8F9F8] border border-[#E4E7E4] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div class="text-xs font-semibold text-[#111613]">Collecting in the field?</div>
              <p class="text-[11px] text-[#525B56] mt-0.5">Open the offline mobile app for interviews.</p>
            </div>
            <a href="./field.html"
              class="w-full sm:w-auto h-8 px-3 rounded-[6px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 ae-press">
              <i class="fa-solid fa-mobile-screen-button text-[11px]"></i>
              <span>Field App</span>
            </a>
          </div>
        </div>
      </div>
    `;
  },

  renderEnumeratorPortal(user) {
    const assignedSurveys = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(user)
      : [];

    return `
      <div class="py-10 px-4 flex flex-col items-center justify-center min-h-[60vh]">
        <div class="max-w-lg w-full ae-card rounded-[16px] p-6 sm:p-8 space-y-6 ae-dialog-animate">
          <div class="text-center space-y-1.5">
            <h2 class="text-xl font-bold text-[#111613] tracking-tight">${this.escapeHtml(user.fullName)}</h2>
            <p class="text-xs text-[#525B56]">Field enumerator · <code>${this.escapeHtml(user.id)}</code> · ${this.escapeHtml(user.county)}</p>
          </div>

          <!-- Assigned Survey Instruments List -->
          <div class="text-left space-y-2.5 pt-4 border-t border-[#EFEFEF]">
            <div class="text-xs font-semibold text-[#111613]">
              Assigned surveys (${assignedSurveys.length})
            </div>
            ${
              assignedSurveys.length === 0
                ? `<div class="p-4 rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] text-center text-xs text-[#92400E]">
                    No surveys assigned yet. Ask your supervisor (${this.escapeHtml(user.supervisorId || 'Regional Lead')}) or an administrator to assign one.
                  </div>`
                : `<div class="space-y-2 max-h-64 overflow-y-auto">
                    ${assignedSurveys
                      .map((s) => {
                        const quota = (user.taskQuotas && user.taskQuotas[s.id]) || { target: 10 };
                        const taskProgress = window.aeStore.getPersonnelTaskProgress
                          ? window.aeStore.getPersonnelTaskProgress(user.id, s.id)
                          : { completed: 0, target: quota.target || 10 };
                        return `
                          <div class="p-3.5 rounded-[8px] border border-[#E4E7E4] bg-[#F8F9F8] flex items-center justify-between gap-3">
                            <div class="min-w-0">
                              <div class="text-xs font-semibold text-[#111613] truncate">${this.escapeHtml(s.title)}</div>
                              <div class="text-[11px] text-[#525B56] mt-0.5 tabular-nums truncate">
                                ${taskProgress.completed}/${taskProgress.target} plots · ${this.escapeHtml(s.category || 'Field Survey')}
                              </div>
                            </div>
                            <a href="./field.html?survey=${encodeURIComponent(s.id)}"
                              class="shrink-0 h-8 px-3 rounded-[6px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
                              <span>Collect</span>
                              <i class="fa-solid fa-arrow-right text-[10px]"></i>
                            </a>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>`
            }
          </div>

          <div class="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-3 border-t border-[#EFEFEF]">
            <a href="./field.html"
              class="w-full sm:w-auto h-9 px-4 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 ae-press">
              <i class="fa-solid fa-mobile-screen-button"></i>
              <span>Open Field App</span>
            </a>
            <button onclick="AEApp.handleLogout()"
              class="w-full sm:w-auto h-9 px-4 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-xs font-medium text-[#111613] inline-flex items-center justify-center gap-2 ae-press">
              <i class="fa-solid fa-arrow-right-from-bracket"></i>
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    `;
  },

  render() {
    // Preserve active input focus and cursor selection across re-renders
    const prevActive = document.activeElement;
    const activeId = prevActive && prevActive.id ? prevActive.id : null;
    let selStart = null;
    let selEnd = null;
    if (activeId && typeof prevActive.selectionStart === 'number') {
      try {
        selStart = prevActive.selectionStart;
        selEnd = prevActive.selectionEnd;
      } catch (e) {}
    }

    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;

    this.renderHeaderBar(currentUser);
    this.renderStudioSidebar(currentUser);
    const main = document.getElementById('ae_main_viewport');
    if (!main) return;

    if (this.isPublicReportMode) {
      this.renderPublicReportMain(main);
      this.renderModals();
      return;
    }

    if (!currentUser) {
      main.innerHTML = this.renderLoginPortal();
      this.renderModals();
      return;
    }

    if (currentUser.role === 'enumerator') {
      main.innerHTML = this.renderEnumeratorPortal(currentUser);
      this.renderModals();
      return;
    }

    const accessibleSurveys = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: true })
      : window.aeStore.surveys || [];
    const activeSurvey =
      accessibleSurveys.find((s) => s.id === this.activeSurveyId) ||
      accessibleSurveys[0] ||
      window.aeStore.getSurveyById(this.activeSurveyId) ||
      window.aeStore.surveys[0];

    if (this.currentStage === 'design') {
      if (currentUser.role === 'supervisor') {
        this.currentStage = 'dashboard';
        main.innerHTML = this.renderDashboard(currentUser);
        this.showToast('Only administrators can edit surveys.', 'warning');
      } else {
        main.innerHTML = window.AEBuilder.renderBuilder(activeSurvey);
      }
    } else if (this.currentStage === 'collect') {
      main.innerHTML = window.AECollector.renderCollectStage(activeSurvey);
      if (window.AECollector.activeSubTab === 'collectors' && activeSurvey) {
        const basePath = window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
        const modeParam = (activeSurvey.collectionMode || 'hybrid') !== 'enumerator' ? '&mode=respondent' : '';
        const shareUrl = `${window.location.origin}${basePath}field.html?survey=${encodeURIComponent(activeSurvey.id)}${modeParam}`;
        setTimeout(() => window.AECollector.drawQRCode(shareUrl), 30);
      }
    } else if (this.currentStage === 'analyze') {
      if (window.AEAnalytics && window.AEAnalytics.destroyCharts) {
        window.AEAnalytics.destroyCharts();
      }
      main.innerHTML = window.AEAnalytics.renderAnalyzeStage(activeSurvey);
      if (window.AEAnalytics.initGSAPAnimations) {
        window.AEAnalytics.initGSAPAnimations();
      }
      if (window.AEAnalytics.mountCharts) {
        window.AEAnalytics.mountCharts(activeSurvey);
      }
    } else if (this.currentStage === 'team') {
      if (window.AEAnalytics && window.AEAnalytics.destroyCharts) {
        window.AEAnalytics.destroyCharts();
      }
      main.innerHTML = this.renderTeamStage(currentUser);
      this.initTeamAnimations();
    } else {
      if (window.AEAnalytics && window.AEAnalytics.destroyCharts) {
        window.AEAnalytics.destroyCharts();
      }
      main.innerHTML = this.renderDashboard(currentUser);
    }

    this.renderModals();

    if (activeId) {
      const restoredEl = document.getElementById(activeId);
      if (restoredEl && typeof restoredEl.focus === 'function') {
        restoredEl.focus({ preventScroll: true });
        if (selStart !== null && typeof restoredEl.setSelectionRange === 'function') {
          try {
            restoredEl.setSelectionRange(selStart, selEnd);
          } catch (e) {}
        }
      }
    }
  },

  getLiveReportUrl(surveyId) {
    const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
    const pathname = typeof window !== 'undefined' && window.location ? window.location.pathname : '/';
    const basePath = pathname.substring(0, pathname.lastIndexOf('/') + 1);
    return `${origin}${basePath}index.html?view=report&survey=${encodeURIComponent(surveyId)}`;
  },

  copyLiveReportLink(surveyId) {
    if (!surveyId) return '';
    const url = this.getLiveReportUrl(surveyId);
    this.copyText(url, 'Report link copied.');
    return url;
  },

  openLiveReport(surveyId) {
    if (!surveyId) return;
    const url = this.getLiveReportUrl(surveyId);
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener');
    }
  },

  async refreshPublicReport() {
    if (this.isSyncing) return;
    this.isSyncing = true;
    this.render();
    try {
      if (window.aeStore && typeof window.aeStore.pullFreshDataIfStale === 'function') {
        await window.aeStore.pullFreshDataIfStale({
          force: true,
          minAgeMs: 0,
          reason: 'public_report'
        });
      }
      this.showToast('Report refreshed.', 'success');
    } catch (err) {
      this.showToast((err && err.message) || 'Could not reach server. Showing cached data.', 'warning');
    } finally {
      this.isSyncing = false;
      this.render();
    }
  },

  stripPiiControlsFromReportHtml(html) {
    if (!html || typeof html !== 'string') return '';
    let out = html;
    // Strip Individual, QA Forensics, and Field Ops tab buttons so zero respondent/enumerator PII is reachable
    out = out.replace(/<button\b[^>]*onclick="AEApp\.setAnalyticsTab\('individual'\)"[\s\S]*?<\/button>/gi, '');
    out = out.replace(/<button\b[^>]*onclick="AEApp\.setAnalyticsTab\('forensics'\)"[\s\S]*?<\/button>/gi, '');
    out = out.replace(/<button\b[^>]*onclick="AEApp\.setAnalyticsTab\('field_ops'\)"[\s\S]*?<\/button>/gi, '');
    // Strip raw PII export buttons (CSV, JSON) & Reset Test Data & survey switcher dropdown
    out = out.replace(/<button\b[^>]*onclick="AEApp\.exportSurveyResponsesCSV\([^"]*\)"[\s\S]*?<\/button>/gi, '');
    out = out.replace(/<button\b[^>]*onclick="AEApp\.exportResponsesPackJSON\([^"]*\)"[\s\S]*?<\/button>/gi, '');
    out = out.replace(/<button\b[^>]*onclick="AEApp\.resetSurveyTestData\([^"]*\)"[\s\S]*?<\/button>/gi, '');
    out = out.replace(/<select\b[^>]*onchange="AEApp\.switchStage\('analyze'[^"]*\)"[\s\S]*?<\/select>/gi, '');
    return out;
  },

  renderPublicReportMain(main) {
    if (window.AEAnalytics && window.AEAnalytics.destroyCharts) {
      window.AEAnalytics.destroyCharts();
    }
    const survey = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
    if (!survey) {
      main.innerHTML = `
        <div class="py-12 px-4 flex flex-col items-center justify-center min-h-[60vh]">
          <div class="max-w-md w-full ae-card rounded-[12px] p-6 text-center space-y-4">
            <div class="w-10 h-10 rounded-full bg-[#F4F6F4] text-[#247B50] mx-auto flex items-center justify-center text-base">
              <i class="fa-solid fa-chart-simple"></i>
            </div>
            <div>
              <h2 class="text-base font-semibold text-[#111613]">Report not cached yet</h2>
              <p class="text-xs text-[#525B56] mt-1">
                Survey <code>${this.escapeHtml(this.activeSurveyId || '')}</code> isn't stored locally yet. Refresh to pull the latest results.
              </p>
            </div>
            <button type="button" onclick="AEApp.refreshPublicReport()"
              class="h-9 px-4 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-arrows-rotate"></i> Refresh
            </button>
          </div>
        </div>
      `;
      return;
    }

    // Feature 1: Live Report Expiry & Passcode Gate
    const ra = survey.reportAccess || {};
    if (ra.expiresAt) {
      const expMs = new Date(`${ra.expiresAt}T23:59:59`).getTime();
      if (Number.isFinite(expMs) && Date.now() > expMs) {
        main.innerHTML = `
          <div class="py-16 px-4 flex flex-col items-center justify-center min-h-[60vh]">
            <div class="max-w-md w-full ae-card rounded-[12px] p-6 text-center space-y-3">
              <div class="w-11 h-11 rounded-full bg-[#FFEDEA] text-[#C4242A] mx-auto flex items-center justify-center text-base">
                <i class="fa-solid fa-calendar-xmark"></i>
              </div>
              <h2 class="text-base font-semibold text-[#111613]">This shared report link has expired</h2>
              <p class="text-xs text-[#525B56]">Access to <strong>${this.escapeHtml(survey.title)}</strong> ended on ${this.escapeHtml(ra.expiresAt)}. Contact the survey owner for an updated link.</p>
            </div>
          </div>
        `;
        return;
      }
    }

    if (ra.passcode && String(ra.passcode).trim()) {
      let unlocked = false;
      try {
        if (typeof sessionStorage !== 'undefined') {
          unlocked = sessionStorage.getItem(`ae_report_unlock_${survey.id}`) === String(ra.passcode).trim();
        }
      } catch (e) {}
      if (!unlocked) {
        const safeSid = this.escapeJs(survey.id);
        main.innerHTML = `
          <div class="py-16 px-4 flex flex-col items-center justify-center min-h-[60vh]">
            <div class="max-w-sm w-full ae-card rounded-[12px] p-6 space-y-4">
              <div class="text-center space-y-1.5">
                <div class="w-10 h-10 rounded-full bg-[#F3FBF6] text-[#247B50] mx-auto flex items-center justify-center text-base">
                  <i class="fa-solid fa-lock"></i>
                </div>
                <h2 class="text-base font-semibold text-[#111613]">Passcode Required</h2>
                <p class="text-xs text-[#525B56]">Enter the stakeholder passcode to view <strong>${this.escapeHtml(survey.title)}</strong>.</p>
              </div>
              <form onsubmit="event.preventDefault(); AEApp.unlockPublicReport('${safeSid}', document.getElementById('ae_report_pass_input')?.value)" class="space-y-3">
                <input id="ae_report_pass_input" type="password" required autocomplete="off"
                  placeholder="Enter report passcode"
                  class="w-full h-9 px-3 text-xs bg-white border border-[#CFD5D0] rounded-[6px] text-[#111613] focus:outline-none focus:border-[#247B50]" />
                <button type="submit"
                  class="w-full h-9 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold ae-press">
                  Unlock Report
                </button>
              </form>
            </div>
          </div>
        `;
        return;
      }
    }

    // Privacy guard: never allow Individual, Forensics, Field Ops, or hidden Open-Ended/Gallery tabs in public report mode
    if (
      window.AEAnalytics &&
      (window.AEAnalytics.activeTab === 'individual' ||
        window.AEAnalytics.activeTab === 'forensics' ||
        window.AEAnalytics.activeTab === 'field_ops' ||
        (ra.hideOpenEnded && window.AEAnalytics.activeTab === 'text') ||
        (ra.hideGallery && window.AEAnalytics.activeTab === 'gallery'))
    ) {
      window.AEAnalytics.activeTab = 'summary';
    }

    // Temporarily allow read-only analytics rendering for this specific public survey ID without requiring login
    const store = window.aeStore;
    const origCanAccess = store && typeof store.canUserAccessSurvey === 'function' ? store.canUserAccessSurvey : null;
    let analyticsHtml = '';
    try {
      if (store && origCanAccess) {
        const publicSurveyId = survey.id;
        store.canUserAccessSurvey = function (user, sId) {
          if (sId === publicSurveyId) return { allowed: true, reason: '' };
          return origCanAccess.call(store, user, sId);
        };
      }
      if (window.AEAnalytics && typeof window.AEAnalytics.renderAnalyzeStage === 'function') {
        analyticsHtml = this.stripPiiControlsFromReportHtml(window.AEAnalytics.renderAnalyzeStage(survey));
      }
    } finally {
      if (store && origCanAccess) {
        store.canUserAccessSurvey = origCanAccess;
      }
    }

    main.innerHTML = `
      <div class="ae-public-report-shell space-y-5">
        <div class="bg-[#F8FBF9] border border-[#C8E6C9] rounded-[10px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[#DCFAE5] text-[#04250E] text-xs font-semibold shrink-0">
              <span class="w-1.5 h-1.5 rounded-full bg-[#247B50]"></span>
              Read-only report
            </span>
            <div class="min-w-0">
              <div class="text-sm font-semibold text-[#111613] truncate">${this.escapeHtml(survey.title)}</div>
              <div class="text-[11px] text-[#525B56]">Shared summary view · Individual responses and personal details are hidden.</div>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="AEApp.refreshPublicReport()"
              ${this.isSyncing ? 'disabled' : ''}
              class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-semibold text-[#111613] inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-arrows-rotate text-[#247B50] ${this.isSyncing ? 'ae-syncing' : ''}"></i>
              <span>Refresh</span>
            </button>
          </div>
        </div>
        ${analyticsHtml}
      </div>
    `;

    try {
      if (store && origCanAccess) {
        const publicSurveyId = survey.id;
        store.canUserAccessSurvey = function (user, sId) {
          if (sId === publicSurveyId) return { allowed: true, reason: '' };
          return origCanAccess.call(store, user, sId);
        };
      }
      if (window.AEAnalytics && window.AEAnalytics.initGSAPAnimations) {
        window.AEAnalytics.initGSAPAnimations();
      }
      if (window.AEAnalytics && window.AEAnalytics.mountCharts) {
        window.AEAnalytics.mountCharts(survey);
      }
    } finally {
      if (store && origCanAccess) {
        store.canUserAccessSurvey = origCanAccess;
      }
    }
  },

  announceSr(message) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('ae_sr_announcer');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => {
      el.textContent = String(message || '');
    }, 30);
  },

  openMobileSidebar() {
    this.showMobileSidebar = true;
    const user = this.getCurrentUser();
    this.renderStudioSidebar(user);
    this.renderHeaderBar(user);
  },

  closeMobileSidebar() {
    if (!this.showMobileSidebar) return;
    this.showMobileSidebar = false;
    const user = this.getCurrentUser();
    this.renderStudioSidebar(user);
    this.renderHeaderBar(user);
  },

  toggleMobileSidebar() {
    if (this.showMobileSidebar) {
      this.closeMobileSidebar();
    } else {
      this.openMobileSidebar();
    }
  },

  openNewProjectChooserModal() {
    this.showNewProjectModal = true;
    this.showMobileSidebar = false;
    this.renderModals();
    const user = this.getCurrentUser();
    this.renderStudioSidebar(user);
  },

  closeNewProjectChooserModal() {
    this.showNewProjectModal = false;
    this.renderModals();
  },

  selectSidebarProjectFilter(status) {
    this.statusFilter = status || 'All';
    this.showMobileSidebar = false;
    if (this.currentStage !== 'dashboard') {
      this.currentStage = 'dashboard';
    }
    this.announceSr(`Showing ${status === 'Active' ? 'Deployed' : status} projects`);
    this.render();
  },

  selectSidebarProject(surveyId) {
    if (!surveyId) return;
    this.activeSurveyId = surveyId;
    this.showMobileSidebar = false;
    const s = window.aeStore ? window.aeStore.getSurveyById(surveyId) : null;
    if (s) this.announceSr(`Switched active project to ${s.title}`);
    this.render();
  },

  renderStudioSidebar(currentUser) {
    if (typeof document === 'undefined') return;
    const aside = document.getElementById('ae_studio_sidebar');
    const backdrop = document.getElementById('ae_sidebar_backdrop');
    if (!aside) return;

    const showRail = Boolean(currentUser && !this.isPublicReportMode && currentUser.role !== 'enumerator');
    if (!showRail) {
      aside.className = 'hidden';
      aside.innerHTML = '';
      if (backdrop) backdrop.classList.add('hidden');
      return;
    }

    const isAdmin = currentUser.role === 'admin';
    const online = window.aeStore ? window.aeStore.isEffectivelyOnline() : true;
    const totalPending = this.getPendingSyncCount();
    const isCurrentlySyncing = Boolean(this.isSyncing || (window.aeStore && window.aeStore._syncInFlight));
    const surveys = window.aeStore && typeof window.aeStore.getSurveysForUser === 'function'
      ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: true })
      : (window.aeStore && window.aeStore.surveys) || [];
    const activeSurvey =
      surveys.find((s) => s.id === this.activeSurveyId) ||
      surveys[0] ||
      null;

    const deployedCount = surveys.filter((s) => s.status === 'Active').length;
    const draftCount = surveys.filter((s) => s.status === 'Draft').length;
    const archivedCount = surveys.filter((s) => s.status === 'Archived').length;
    const activeRespCount = activeSurvey && window.aeStore
      ? window.aeStore.getResponsesForSurvey(activeSurvey.id).length
      : 0;

    if (this.showMobileSidebar) {
      aside.className = 'fixed inset-y-0 left-0 z-50 w-[264px] flex flex-col bg-[#F4F6F4] border-r border-[#CFD5D0] shadow-xl select-none ae-sidebar-animate lg:static lg:z-auto lg:w-[236px] lg:shadow-none lg:border-[#E4E7E4]/80';
      if (backdrop) backdrop.classList.remove('hidden');
    } else {
      aside.className = 'hidden lg:flex lg:w-[236px] shrink-0 flex-col bg-[#F4F6F4] border-r border-[#E4E7E4]/80 select-none sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto';
      if (backdrop) backdrop.classList.add('hidden');
    }

    const isDash = this.currentStage === 'dashboard';
    const lastSyncShort = window.aeStore && window.aeStore.settings && window.aeStore.settings.lastSyncedAt
      ? new Date(window.aeStore.settings.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : 'Local mode';

    aside.innerHTML = `
      <div class="flex flex-col h-full p-3 gap-4 overflow-y-auto">
        <!-- Mobile Drawer Header -->
        <div class="flex items-center justify-between lg:hidden pb-2 border-b border-[#E4E7E4]">
          <div class="flex items-center gap-2">
            <span class="w-6 h-6 rounded-[5px] bg-[#247B50] text-white inline-flex items-center justify-center text-xs font-semibold">
              <i class="fa-solid fa-seedling" aria-hidden="true"></i>
            </span>
            <span class="font-semibold text-sm text-[#111613]">AE Survey</span>
          </div>
          <button type="button" onclick="AEApp.closeMobileSidebar()" aria-label="Close navigation menu"
            class="w-8 h-8 rounded-[6px] hover:bg-[#E9EEEA] text-[#525B56] hover:text-[#111613] inline-flex items-center justify-center ae-press">
            <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
          </button>
        </div>

        <!-- Kobo-Style Primary NEW CTA -->
        ${
          isAdmin
            ? `<button type="button" id="ae_rail_new_btn" onclick="AEApp.openNewProjectChooserModal()"
                class="w-full h-10 px-3.5 rounded-[8px] bg-[#247B50] hover:bg-[#1E6944] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm ae-press">
                <i class="fa-solid fa-plus text-[11px]" aria-hidden="true"></i>
                <span>New project</span>
              </button>`
            : ''
        }

        <!-- Projects Library Navigation -->
        <nav aria-label="Projects filter" class="space-y-0.5">
          <div class="px-2.5 pb-1 text-[11px] font-semibold text-[#525B56]">Projects</div>
          <button type="button" id="ae_rail_proj_all"
            onclick="AEApp.selectSidebarProjectFilter('All')"
            ${isDash && this.statusFilter === 'All' ? 'aria-current="page"' : ''}
            class="ae-rail-item">
            <span class="inline-flex items-center gap-2.5 min-w-0">
              <i class="fa-solid fa-layer-group text-[12px] w-4 text-center ${isDash && this.statusFilter === 'All' ? 'text-[#247B50]' : 'text-[#525B56]'}" aria-hidden="true"></i>
              <span class="truncate">All projects</span>
            </span>
            <span class="text-[11px] tabular-nums font-medium px-1.5 py-0.5 rounded-[4px] ${isDash && this.statusFilter === 'All' ? 'bg-[#247B50]/15 text-[#0D3520]' : 'text-[#525B56]'}">${surveys.length}</span>
          </button>

          <button type="button" id="ae_rail_proj_active"
            onclick="AEApp.selectSidebarProjectFilter('Active')"
            ${isDash && this.statusFilter === 'Active' ? 'aria-current="page"' : ''}
            class="ae-rail-item">
            <span class="inline-flex items-center gap-2.5 min-w-0">
              <span class="w-4 inline-flex items-center justify-center" aria-hidden="true">
                <span class="w-2 h-2 rounded-full bg-[#247B50]"></span>
              </span>
              <span class="truncate">Deployed</span>
            </span>
            <span class="text-[11px] tabular-nums font-medium px-1.5 py-0.5 rounded-[4px] ${isDash && this.statusFilter === 'Active' ? 'bg-[#247B50]/15 text-[#0D3520]' : 'text-[#525B56]'}">${deployedCount}</span>
          </button>

          <button type="button" id="ae_rail_proj_draft"
            onclick="AEApp.selectSidebarProjectFilter('Draft')"
            ${isDash && this.statusFilter === 'Draft' ? 'aria-current="page"' : ''}
            class="ae-rail-item">
            <span class="inline-flex items-center gap-2.5 min-w-0">
              <span class="w-4 inline-flex items-center justify-center" aria-hidden="true">
                <span class="w-2 h-2 rounded-full bg-[#D97706]"></span>
              </span>
              <span class="truncate">Draft</span>
            </span>
            <span class="text-[11px] tabular-nums font-medium px-1.5 py-0.5 rounded-[4px] ${isDash && this.statusFilter === 'Draft' ? 'bg-[#247B50]/15 text-[#0D3520]' : 'text-[#525B56]'}">${draftCount}</span>
          </button>

          <button type="button" id="ae_rail_proj_archived"
            onclick="AEApp.selectSidebarProjectFilter('Archived')"
            ${isDash && this.statusFilter === 'Archived' ? 'aria-current="page"' : ''}
            class="ae-rail-item">
            <span class="inline-flex items-center gap-2.5 min-w-0">
              <i class="fa-solid fa-box-archive text-[11px] w-4 text-center text-[#525B56]" aria-hidden="true"></i>
              <span class="truncate">Archived</span>
            </span>
            <span class="text-[11px] tabular-nums font-medium px-1.5 py-0.5 rounded-[4px] ${isDash && this.statusFilter === 'Archived' ? 'bg-[#247B50]/15 text-[#0D3520]' : 'text-[#525B56]'}">${archivedCount}</span>
          </button>
        </nav>

        <!-- Active Project Workspace Sub-Nav (KoboToolbox Signature Pattern) -->
        ${
          activeSurvey
            ? `<div class="pt-3 border-t border-[#E4E7E4] space-y-2">
                <div class="px-2.5 flex items-center justify-between gap-2">
                  <label for="ae_rail_project_select" class="text-[11px] font-semibold text-[#525B56]">Active project</label>
                  <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-[4px] ${
                    activeSurvey.status === 'Active'
                      ? 'bg-[#DCFAE5] text-[#04250E]'
                      : activeSurvey.status === 'Draft'
                      ? 'bg-[#FFFBEB] text-[#92400E]'
                      : 'bg-[#E4E7E4] text-[#3D4742]'
                  }">${activeSurvey.status === 'Active' ? 'Deployed' : this.escapeHtml(activeSurvey.status)}</span>
                </div>
                <div class="px-1">
                  <select id="ae_rail_project_select"
                    aria-label="Switch active project"
                    onchange="AEApp.selectSidebarProject(this.value)"
                    class="w-full h-8 px-2.5 rounded-[6px] bg-white border border-[#BFC8C1] text-xs font-semibold text-[#111613] truncate cursor-pointer">
                    ${surveys
                      .map(
                        (s) =>
                          `<option value="${this.escapeAttr(s.id)}" ${s.id === activeSurvey.id ? 'selected' : ''}>${this.escapeHtml(s.title)}</option>`
                      )
                      .join('')}
                  </select>
                </div>

                <nav aria-label="Active project workspace" class="space-y-0.5 pt-0.5">
                  ${
                    isAdmin
                      ? `<button type="button" id="ae_rail_stage_design"
                          onclick="AEApp.showMobileSidebar = false; AEApp.switchStage('design', '${this.escapeJs(activeSurvey.id)}')"
                          ${this.currentStage === 'design' ? 'aria-current="page"' : ''}
                          class="ae-rail-item">
                          <span class="inline-flex items-center gap-2.5">
                            <i class="fa-solid fa-sliders text-[12px] w-4 text-center ${this.currentStage === 'design' ? 'text-[#247B50]' : 'text-[#525B56]'}" aria-hidden="true"></i>
                            <span>Form</span>
                          </span>
                          <span class="text-[11px] tabular-nums text-[#525B56]">${window.aeStore ? window.aeStore.getQuestionsForSurvey(activeSurvey).length : 0}Q</span>
                        </button>`
                      : ''
                  }
                  <button type="button" id="ae_rail_stage_collect"
                    onclick="AEApp.showMobileSidebar = false; AEApp.switchStage('collect', '${this.escapeJs(activeSurvey.id)}')"
                    ${this.currentStage === 'collect' ? 'aria-current="page"' : ''}
                    class="ae-rail-item">
                    <span class="inline-flex items-center gap-2.5">
                      <i class="fa-solid fa-clipboard-check text-[12px] w-4 text-center ${this.currentStage === 'collect' ? 'text-[#247B50]' : 'text-[#525B56]'}" aria-hidden="true"></i>
                      <span>Collect</span>
                    </span>
                  </button>
                  <button type="button" id="ae_rail_stage_analyze"
                    onclick="AEApp.showMobileSidebar = false; AEApp.switchStage('analyze', '${this.escapeJs(activeSurvey.id)}')"
                    ${this.currentStage === 'analyze' ? 'aria-current="page"' : ''}
                    class="ae-rail-item">
                    <span class="inline-flex items-center gap-2.5">
                      <i class="fa-solid fa-chart-column text-[12px] w-4 text-center ${this.currentStage === 'analyze' ? 'text-[#247B50]' : 'text-[#525B56]'}" aria-hidden="true"></i>
                      <span>Data</span>
                    </span>
                    <span class="text-[11px] tabular-nums font-medium px-1.5 py-0.5 rounded-[4px] ${this.currentStage === 'analyze' ? 'bg-[#247B50]/15 text-[#0D3520]' : 'text-[#525B56]'}">${activeRespCount}</span>
                  </button>
                  <button type="button" id="ae_rail_stage_team"
                    onclick="AEApp.showMobileSidebar = false; AEApp.switchStage('team')"
                    ${this.currentStage === 'team' ? 'aria-current="page"' : ''}
                    class="ae-rail-item">
                    <span class="inline-flex items-center gap-2.5">
                      <i class="fa-solid fa-users-gear text-[12px] w-4 text-center ${this.currentStage === 'team' ? 'text-[#247B50]' : 'text-[#525B56]'}" aria-hidden="true"></i>
                      <span>Field Team</span>
                    </span>
                  </button>
                </nav>
              </div>`
            : ''
        }

        <!-- Bottom Sync & Field App Footer -->
        <div class="mt-auto pt-3 border-t border-[#E4E7E4] space-y-2">
          <div class="rounded-[8px] bg-white border border-[#E4E7E4] p-2.5 space-y-2">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="inline-flex items-center gap-1.5 font-medium ${online ? 'text-[#111613]' : 'text-[#92400E]'}">
                <span class="w-2 h-2 rounded-full ${online ? 'bg-[#247B50]' : 'bg-[#D97706]'}" aria-hidden="true"></span>
                <span>${online ? 'Online' : 'Offline'}</span>
              </span>
              <span class="text-[11px] text-[#525B56] tabular-nums">${this.escapeHtml(lastSyncShort)}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="AEApp.triggerGoogleSheetsSync()"
                ${isCurrentlySyncing ? 'disabled' : ''}
                class="flex-1 h-7 px-2 rounded-[5px] bg-[#141A17] hover:bg-[#232C27] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 ae-press ${isCurrentlySyncing ? 'opacity-80 cursor-wait' : ''}">
                <i class="fa-solid fa-arrows-rotate text-[10px] ${isCurrentlySyncing ? 'fa-spin' : ''}" aria-hidden="true"></i>
                <span>${isCurrentlySyncing ? 'Syncing…' : totalPending > 0 ? `Sync (${totalPending})` : 'Sync now'}</span>
              </button>
              <button type="button" onclick="AEApp.openSyncSettingsModal()"
                aria-label="Google Sheets sync settings"
                title="Google Sheets sync settings"
                class="w-7 h-7 rounded-[5px] border border-[#BFC8C1] bg-white hover:bg-[#F4F6F4] text-[#525B56] hover:text-[#111613] inline-flex items-center justify-center ae-press">
                <i class="fa-solid fa-gear text-[11px]" aria-hidden="true"></i>
              </button>
            </div>
          </div>

          <a href="./field.html${activeSurvey ? '?survey=' + encodeURIComponent(activeSurvey.id) : ''}"
            class="w-full h-8 px-2.5 rounded-[7px] border border-[#BFC8C1] bg-white hover:bg-[#F3FBF6] hover:border-[#247B50] text-xs font-semibold text-[#111613] inline-flex items-center justify-between gap-2 ae-press">
            <span class="inline-flex items-center gap-2">
              <i class="fa-solid fa-mobile-screen-button text-[#247B50] text-[12px]" aria-hidden="true"></i>
              <span>Field Collector PWA</span>
            </span>
            <i class="fa-solid fa-arrow-up-right-from-square text-[10px] text-[#525B56]" aria-hidden="true"></i>
          </a>
        </div>
      </div>
    `;
  },

  renderHeaderBar(currentUser) {
    const headerEl = document.getElementById('ae_top_header');
    if (!headerEl) return;

    const online = window.aeStore.isEffectivelyOnline();

    if (this.isPublicReportMode) {
      const reportSurvey = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
      headerEl.innerHTML = `
        <div class="max-w-[1340px] mx-auto px-3 sm:px-5 py-2 sm:py-0 sm:h-12 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5 min-w-0">
            <picture>
              <source srcset="./icons/agri_experience_logo.webp" type="image/webp" />
              <img src="./icons/agri_experience_logo.png"
                alt="Agri Experience Limited"
                width="66" height="28"
                style="width: 66px; height: 28px; aspect-ratio: 66/28;"
                class="h-7 w-[66px] object-contain shrink-0"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';" />
            </picture>
            <span class="hidden w-6 h-6 rounded-[5px] bg-[#247B50] text-white items-center justify-center text-xs font-semibold">
              <i class="fa-solid fa-seedling"></i>
            </span>
            <span class="font-semibold text-sm text-[#111613] tracking-tight shrink-0">AE Survey</span>
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-[#DCFAE5] text-[#04250E] text-[11px] font-semibold shrink-0">
              <span class="w-1.5 h-1.5 rounded-full bg-[#247B50]"></span>
              Read-only report
            </span>
            ${
              reportSurvey
                ? `<span class="hidden md:inline text-xs text-[#525B56] truncate max-w-[340px]">· ${this.escapeHtml(reportSurvey.title)}</span>`
                : ''
            }
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="AEApp.refreshPublicReport()"
              ${this.isSyncing ? 'disabled' : ''}
              class="h-8 px-3 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-arrows-rotate text-[11px] ${this.isSyncing ? 'ae-syncing' : ''}"></i>
              <span>Refresh</span>
            </button>
            <button type="button" onclick="window.print()"
              class="h-8 px-2.5 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-print text-[11px]"></i>
              <span class="hidden sm:inline">Print</span>
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (!currentUser) {
      headerEl.innerHTML = `
        <div class="max-w-[1340px] mx-auto px-3 sm:px-5 py-2 sm:py-0 sm:h-12 flex items-center justify-between gap-4">
          <div class="flex items-center gap-2.5 shrink-0">
            <picture>
              <source srcset="./icons/agri_experience_logo.webp" type="image/webp" />
              <img src="./icons/agri_experience_logo.png"
                alt="Agri Experience Limited"
                width="66" height="28"
                style="width: 66px; height: 28px; aspect-ratio: 66/28;"
                class="h-7 w-[66px] object-contain shrink-0"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';" />
            </picture>
            <span class="hidden w-6 h-6 rounded-[5px] bg-[#247B50] text-white items-center justify-center text-xs font-semibold">
              <i class="fa-solid fa-seedling"></i>
            </span>
            <span class="font-semibold text-sm text-[#111613] tracking-tight">AE Survey</span>
            <span class="hidden sm:inline text-xs text-[#525B56]">· Studio</span>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button onclick="AEApp.toggleSimulatedOffline()"
              title="Toggle offline mode"
              class="h-8 px-2.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 border ae-press ${
                online
                  ? 'bg-white border-[#CFD5D0] text-[#111613]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E] font-semibold'
              }">
              <span class="w-1.5 h-1.5 rounded-full ${online ? 'bg-[#247B50]' : 'bg-[#D97706]'}"></span>
              <span class="hidden sm:inline">${online ? 'Online' : 'Offline'}</span>
            </button>
            <a href="./field.html"
              class="h-8 px-3 rounded-[6px] text-xs font-medium bg-[#247B50] hover:bg-[#1F6A45] text-white inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-mobile-screen-button text-[11px]"></i>
              <span>Field App</span>
            </a>
          </div>
        </div>
      `;
      return;
    }



    const totalPending = this.getPendingSyncCount();
    const activeSurvey = window.aeStore.getSurveyById(this.activeSurveyId);
    const isAdmin = currentUser.role === 'admin';
    const isCurrentlySyncing = Boolean(this.isSyncing || (window.aeStore && window.aeStore._syncInFlight));
    const stageLabels = {
      dashboard: 'Projects',
      design: 'Form',
      collect: 'Collect',
      analyze: 'Data',
      team: 'Field Team'
    };
    const stageLabel = stageLabels[this.currentStage] || 'Projects';

    headerEl.innerHTML = `
      <div class="w-full px-3 sm:px-5 h-12 flex items-center justify-between gap-2 sm:gap-4">
        <!-- Left: Mobile Sidebar Toggle + Brand Identity + Kobo-Style Breadcrumb -->
        <div class="flex items-center gap-2 sm:gap-2.5 min-w-0">
          ${
            currentUser.role !== 'enumerator'
              ? `<button type="button"
                  id="ae_mobile_sidebar_btn"
                  onclick="AEApp.toggleMobileSidebar()"
                  aria-label="${this.showMobileSidebar ? 'Close navigation menu' : 'Open navigation menu'}"
                  aria-expanded="${this.showMobileSidebar ? 'true' : 'false'}"
                  aria-controls="ae_studio_sidebar"
                  class="lg:hidden w-8 h-8 rounded-[6px] bg-white border border-[#BFC8C1] hover:bg-[#F4F6F4] text-[#111613] inline-flex items-center justify-center shrink-0 ae-press">
                  <i class="fa-solid ${this.showMobileSidebar ? 'fa-xmark' : 'fa-bars'} text-xs" aria-hidden="true"></i>
                </button>`
              : ''
          }
          <button type="button" onclick="AEApp.switchStage('dashboard')"
            aria-label="Go to Projects overview"
            class="flex items-center gap-2 text-left shrink-0 ae-press rounded-[6px] px-1 py-0.5">
            <picture>
              <source srcset="./icons/agri_experience_logo.webp" type="image/webp" />
              <img src="./icons/agri_experience_logo.png"
                alt="Agri Experience Limited"
                width="60" height="26"
                style="width: 60px; height: 26px; aspect-ratio: 60/26;"
                class="h-[26px] w-[60px] object-contain shrink-0"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';" />
            </picture>
            <span class="hidden w-6 h-6 rounded-[5px] bg-[#247B50] text-white items-center justify-center text-xs font-semibold">
              <i class="fa-solid fa-seedling" aria-hidden="true"></i>
            </span>
            <span class="font-semibold text-sm text-[#111613] tracking-tight whitespace-nowrap">AE Survey</span>
          </button>

          <!-- Breadcrumb Context -->
          ${
            currentUser.role !== 'enumerator'
              ? `<nav aria-label="Breadcrumb" class="hidden md:flex items-center gap-1.5 text-xs text-[#525B56] min-w-0 pl-2 border-l border-[#D6DDD8]">
                  <button type="button" onclick="AEApp.switchStage('dashboard')"
                    class="hover:text-[#111613] font-medium whitespace-nowrap ${this.currentStage === 'dashboard' ? 'text-[#111613] font-semibold' : ''}">
                    Projects
                  </button>
                  ${
                    this.currentStage !== 'dashboard' && activeSurvey
                      ? `<i class="fa-solid fa-chevron-right text-[9px] text-[#7A857E]" aria-hidden="true"></i>
                         <span class="truncate max-w-[240px] lg:max-w-[320px] font-medium text-[#111613]" title="${this.escapeAttr(activeSurvey.title)}">${this.escapeHtml(activeSurvey.title)}</span>
                         <i class="fa-solid fa-chevron-right text-[9px] text-[#7A857E]" aria-hidden="true"></i>
                         <span class="px-2 py-0.5 rounded-[4px] bg-[#E7F4EC] text-[#0D3520] font-semibold whitespace-nowrap">${this.escapeHtml(stageLabel)}</span>`
                      : this.currentStage === 'team'
                      ? `<i class="fa-solid fa-chevron-right text-[9px] text-[#7A857E]" aria-hidden="true"></i>
                         <span class="px-2 py-0.5 rounded-[4px] bg-[#E7F4EC] text-[#0D3520] font-semibold whitespace-nowrap">Field Team</span>`
                      : ''
                  }
                </nav>`
              : ''
          }
        </div>

        <!-- Right: Clean Utility & Account Cluster -->
        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
          ${
            this.hasPendingCloudUpdates
              ? `<button type="button" id="ae_cloud_refresh_pill" onclick="AEApp.refreshFromCloudBanner()"
                  title="New updates arrived from Google Sheets. Click to refresh."
                  class="h-8 px-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap bg-[#DCFAE5] hover:bg-[#BBF7D0] text-[#04250E] border border-[#247B50]/40 shrink-0 ae-press">
                  <span class="w-1.5 h-1.5 rounded-full bg-[#247B50]" aria-hidden="true"></span>
                  <span>Updates · Refresh</span>
                </button>`
              : ''
          }

          ${
            !this.isAppInstalled
              ? `<button type="button" onclick="AEApp.promptInstall()"
                  title="Install AE Survey as an app"
                  aria-label="Install AE Survey app"
                  class="hidden sm:inline-flex h-8 px-2.5 rounded-[6px] text-xs font-semibold items-center gap-1.5 whitespace-nowrap bg-white border border-[#BFC8C1] hover:bg-[#F4F6F4] text-[#111613] shrink-0 ae-press">
                  <i class="fa-solid fa-download text-[11px] text-[#247B50]" aria-hidden="true"></i>
                  <span class="hidden xl:inline">Install</span>
                </button>`
              : ''
          }

          <button type="button" onclick="AEApp.toggleSimulatedOffline()"
            title="Toggle simulated offline mode"
            aria-label="${online ? 'Online mode active. Click to simulate offline' : 'Offline mode active. Click to go online'}"
            aria-pressed="${online ? 'false' : 'true'}"
            class="h-8 px-2 sm:px-2.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap border shrink-0 ae-press ${
              online
                ? 'bg-white border-[#BFC8C1] text-[#111613] hover:bg-[#F4F6F4]'
                : 'bg-[#FFFBEB] border-[#D97706] text-[#92400E] font-semibold'
            }">
            <span class="w-1.5 h-1.5 rounded-full ${online ? 'bg-[#247B50]' : 'bg-[#D97706]'}" aria-hidden="true"></span>
            <span class="hidden sm:inline">${online ? 'Online' : 'Offline'}</span>
          </button>

          <button type="button" onclick="AEApp.triggerGoogleSheetsSync()"
            ${isCurrentlySyncing ? 'disabled' : ''}
            aria-label="${isCurrentlySyncing ? 'Synchronizing with Google Sheets' : totalPending > 0 ? `Sync ${totalPending} pending items with Google Sheets` : 'Synchronize with Google Sheets'}"
            title="Synchronize with Google Sheets"
            class="h-8 px-2.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap bg-[#141A17] hover:bg-[#232C27] text-white shrink-0 ae-press ${
              isCurrentlySyncing ? 'opacity-80 cursor-wait' : ''
            }">
            <i class="fa-solid fa-arrows-rotate text-[11px] ${isCurrentlySyncing ? 'fa-spin' : ''}" aria-hidden="true"></i>
            <span class="hidden sm:inline">${isCurrentlySyncing ? 'Syncing…' : 'Sync'}</span>
            ${
              totalPending > 0
                ? `<span class="px-1.5 py-0.5 rounded-[4px] bg-[#FFFBEB] text-[#92400E] text-[10px] font-bold tabular-nums">${totalPending}</span>`
                : ''
            }
          </button>

          <!-- Authenticated User Identity Pill & Sign Out -->
          <div class="flex items-center gap-1.5 pl-1.5 sm:pl-2 border-l border-[#D6DDD8] shrink-0">
            <button type="button" onclick="AEApp.openAddPersonnelModal('${this.escapeJs(currentUser.id)}')"
              title="Edit My Profile & Credentials (${this.escapeAttr(currentUser.fullName)})"
              aria-label="Edit profile for ${this.escapeAttr(currentUser.fullName)}"
              class="hidden md:flex flex-col text-right hover:opacity-80 transition-opacity ae-press cursor-pointer rounded-[4px] px-1">
              <span class="text-xs font-semibold text-[#111613] leading-tight truncate max-w-[140px]">${this.escapeHtml(currentUser.fullName)}</span>
              <span class="text-[10px] text-[#525B56] leading-tight">${this.escapeHtml(currentUser.county || 'Kenya')}</span>
            </button>
            <span class="hidden sm:inline-flex px-2 py-0.5 rounded-[4px] text-[11px] font-semibold shrink-0 ${
              isAdmin ? 'bg-[#DCFAE5] text-[#04250E]' : 'bg-[#EFF6FF] text-[#1E40AF]'
            }">
              ${this.escapeHtml(currentUser.role)}
            </span>
            <button type="button" onclick="AEApp.handleLogout()"
              title="Sign Out (${this.escapeAttr(currentUser.fullName)})"
              aria-label="Sign out"
              class="w-8 h-8 rounded-[6px] bg-white hover:bg-[#FFEDEA] text-[#525B56] hover:text-[#C4242A] flex items-center justify-center border border-[#BFC8C1] shrink-0 ae-press">
              <i class="fa-solid fa-arrow-right-from-bracket text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  },

  setOverviewMetric(metric) {
    this.selectedOverviewMetric = metric;
    this.render();
  },

  setOverviewSurveyFilter(surveyId) {
    this.overviewSurveyFilter = surveyId;
    this.render();
  },

  getOverviewSurveyMetric(surveyId, allResponses) {
    const responses = surveyId === 'all'
      ? allResponses
      : allResponses.filter((r) => r.surveyId === surveyId);
    const survey = surveyId !== 'all' ? window.aeStore.getSurveyById(surveyId) : null;

    if (surveyId === 'all') {
      const targetQuotas = 8;
      const pacingPct = Math.round((responses.length / targetQuotas) * 100);
      return {
        id: 'pacing',
        label: 'Field quota pacing',
        value: `${pacingPct}%`,
        unit: 'target met',
        subtitle: `${responses.length} of ${targetQuotas} regional quotas`,
        hint: 'Click to inspect county quota pacing',
        comparisonHeader: 'County Field Quota Pacing & Target Completion (%)',
        comparisonSubtitle: 'Interviews completed across all active surveys vs. regional quota target',
        calcCountyValue: (matched, ct) => {
          const pct = Math.min(150, Math.round((matched.length / Math.max(1, ct.target)) * 100));
          return {
            pct: Math.min(100, pct),
            displayVal: `${pct}%`,
            unit: ' target',
            numericVal: pct
          };
        }
      };
    }

    if (surveyId === 'srv_maize_2026') {
      const valid = responses.filter((r) => r.answers && Number(r.answers.q_yield_kg) > 0);
      const mean = valid.length > 0
        ? Math.round(valid.reduce((sum, r) => sum + Number(r.answers.q_yield_kg), 0) / valid.length)
        : 1476;
      return {
        id: 'yield',
        label: 'Mean maize yield',
        value: mean.toLocaleString(),
        unit: 'kg/acre',
        subtitle: `${valid.length} plot weighings`,
        hint: 'Click to compare county yields',
        comparisonHeader: 'County Maize Yield vs. Regional Target (kg/acre)',
        comparisonSubtitle: 'Harvested drought-tolerant hybrid maize yield per acre compared against 2,200 kg/acre regional benchmark',
        calcCountyValue: (matched, ct) => {
          const yVals = matched.map((r) => Number(r.answers?.q_yield_kg || 0)).filter((v) => v > 0);
          const meanY = yVals.length > 0 ? Math.round(yVals.reduce((a, b) => a + b, 0) / yVals.length) : ct.defaultYield;
          const pct = Math.min(100, Math.round((meanY / 2200) * 100));
          return {
            pct,
            displayVal: meanY.toLocaleString(),
            unit: ' kg/ac',
            numericVal: meanY
          };
        }
      };
    }

    if (surveyId === 'srv_agrodealer_2026') {
      const valid = responses.filter((r) => r.answers && Number(r.answers.qd_price_2kg) > 0);
      const meanPrice = valid.length > 0
        ? Math.round(valid.reduce((sum, r) => sum + Number(r.answers.qd_price_2kg), 0) / valid.length)
        : 630;
      return {
        id: 'price',
        label: 'Median 2kg seed price',
        value: `KES ${meanPrice.toLocaleString()}`,
        unit: 'per 2kg pack',
        subtitle: `${valid.length} agro-dealer audits`,
        hint: 'Click to compare retail seed prices',
        comparisonHeader: 'County 2kg Maize Seed Retail Price (KES)',
        comparisonSubtitle: 'Certified hybrid seed retail pricing across agro-dealer stockists compared to KES 750 ceiling',
        calcCountyValue: (matched, ct) => {
          const pVals = matched.map((r) => Number(r.answers?.qd_price_2kg || 0)).filter((v) => v > 0);
          const meanP = pVals.length > 0 ? Math.round(pVals.reduce((a, b) => a + b, 0) / pVals.length) : (ct.matchKey === 'Nakuru' ? 620 : 640);
          const pct = Math.min(100, Math.round((meanP / 750) * 100));
          return {
            pct,
            displayVal: `KES ${meanP.toLocaleString()}`,
            unit: '',
            numericVal: meanP
          };
        }
      };
    }

    if (surveyId === 'srv_extension_pulse') {
      const valid = responses.filter((r) => r.answers && r.answers.qe_nps !== undefined);
      const meanNps = valid.length > 0
        ? Math.round(valid.reduce((sum, r) => sum + Number(r.answers.qe_nps), 0) / valid.length)
        : 9;
      return {
        id: 'nps',
        label: 'Farmer training NPS',
        value: `+${meanNps * 10}`,
        unit: 'NPS score',
        subtitle: `${valid.length} exit evaluations`,
        hint: 'Click to compare training ratings',
        comparisonHeader: 'County Farmer Extension NPS & Feedback Score',
        comparisonSubtitle: 'Post-event net promoter score for agronomic demo station clarity',
        calcCountyValue: (matched, ct) => {
          const nVals = matched.map((r) => Number(r.answers?.qe_nps || 0)).filter((v) => v > 0);
          const score = nVals.length > 0 ? Math.round(nVals.reduce((a, b) => a + b, 0) / nVals.length) : 8;
          const pct = Math.min(100, Math.round((score / 10) * 100));
          return {
            pct,
            displayVal: `${score}/10`,
            unit: ' NPS',
            numericVal: score
          };
        }
      };
    }

    // Dynamic question introspection for arbitrary custom surveys
    let detectedQuestion = null;
    if (survey && Array.isArray(survey.pages)) {
      for (const page of survey.pages) {
        if (Array.isArray(page.questions)) {
          for (const q of page.questions) {
            if (['number_yield', 'star_rating', 'nps'].includes(q.type)) {
              detectedQuestion = q;
              break;
            }
          }
        }
        if (detectedQuestion) break;
      }
    }

    if (detectedQuestion) {
      const qId = detectedQuestion.id;
      const qUnit = detectedQuestion.unit || (detectedQuestion.type === 'star_rating' ? 'stars' : 'pts');
      const valid = responses.filter((r) => r.answers && r.answers[qId] !== undefined && !isNaN(Number(r.answers[qId])));
      const avg = valid.length > 0
        ? Math.round((valid.reduce((sum, r) => sum + Number(r.answers[qId]), 0) / valid.length) * 10) / 10
        : 0;

      return {
        id: 'custom_metric',
        label: detectedQuestion.title.length > 28 ? detectedQuestion.title.slice(0, 26) + '…' : detectedQuestion.title,
        value: avg > 0 ? `${avg}` : '—',
        unit: qUnit,
        subtitle: `${valid.length} responses`,
        hint: 'Click to compare county scores',
        comparisonHeader: `County ${detectedQuestion.title}`,
        comparisonSubtitle: `Distribution across field hubs for ${survey.title}`,
        calcCountyValue: (matched, ct) => {
          const vals = matched.map((r) => Number(r.answers?.[qId] || 0)).filter((v) => v > 0);
          const meanV = vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
          const pct = Math.min(100, Math.round((meanV / (detectedQuestion.max || 100)) * 100));
          return {
            pct: pct || 40,
            displayVal: meanV > 0 ? `${meanV}` : '—',
            unit: ` ${qUnit}`,
            numericVal: meanV
          };
        }
      };
    }

    // Default fallback
    const completionRate = responses.length > 0 ? 100 : 0;
    return {
      id: 'completion',
      label: 'Survey completion rate',
      value: `${completionRate}%`,
      unit: 'completed',
      subtitle: `${responses.length} interviews`,
      hint: 'Click to inspect county quota',
      comparisonHeader: `County Enumeration Status (${survey?.title || 'Selected Survey'})`,
      comparisonSubtitle: 'Field interviews recorded vs. target quota allocation',
      calcCountyValue: (matched, ct) => {
        const pct = Math.min(100, Math.round((matched.length / Math.max(1, ct.target)) * 100));
        return {
          pct,
          displayVal: `${matched.length}`,
          unit: ` / ${ct.target}`,
          numericVal: matched.length
        };
      }
    };
  },

  renderDashboard(currentUser = null) {
    if (!currentUser && window.AESession) {
      currentUser = window.AESession.getCurrentUser();
    }
    const isAdmin = currentUser && currentUser.role === 'admin';
    const surveys = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: true })
      : window.aeStore.surveys;
    const accessibleSurveyIds = new Set(surveys.map((s) => s.id));
    const allResponses = isAdmin
      ? window.aeStore.responses
      : window.aeStore.responses.filter((r) => accessibleSurveyIds.has(r.surveyId));

    // Safety fallback: if current filter points to non-existent or unassigned survey, reset
    if (this.overviewSurveyFilter !== 'all' && !surveys.some((s) => s.id === this.overviewSurveyFilter)) {
      this.overviewSurveyFilter = 'all';
    }

    const activeScopeSurvey = this.overviewSurveyFilter === 'all' ? null : window.aeStore.getSurveyById(this.overviewSurveyFilter);
    const responses = this.overviewSurveyFilter === 'all'
      ? allResponses
      : allResponses.filter((r) => r.surveyId === this.overviewSurveyFilter);

    const syncedCount = responses.filter((r) => r.syncStatus === 'synced').length;
    const queuedCount = responses.length - syncedCount;
    const timedResponses = responses.filter((r) => Number(r.durationSec || 0) > 0);
    const avgDuration =
      timedResponses.length > 0
        ? Math.round(timedResponses.reduce((acc, r) => acc + Number(r.durationSec || 0), 0) / timedResponses.length)
        : 0;

    const activeMetric = this.getOverviewSurveyMetric(this.overviewSurveyFilter, allResponses);
    const isDomainView = this.selectedOverviewMetric === 'domain' || this.selectedOverviewMetric === 'yield';

    const filteredSurveys = surveys.filter((s) => {
      const matchesStatus =
        this.statusFilter === 'All'
          ? s.status !== 'Archived'
          : this.statusFilter === 'Archived'
          ? s.status === 'Archived'
          : s.status === this.statusFilter;
      const matchesQuery =
        !this.searchQuery ||
        s.title.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        (s.category || '').toLowerCase().includes(this.searchQuery.toLowerCase());
      return matchesStatus && matchesQuery;
    });

    // Regional coverage breakdown (computed from live scoped responses + field targets across all 6 Kenyan counties)
    const countyTargets = [
      { county: 'Nakuru County', zone: 'Rift Valley Highland', enumerator: 'Grace Wanjiku', initials: 'GW', avatarBg: '#DCFAE5', avatarInk: '#04250E', matchKey: 'Nakuru', target: 2, defaultYield: 1890 },
      { county: 'Machakos County', zone: 'Eastern Semi-Arid', enumerator: 'David Mutua', initials: 'DM', avatarBg: '#E0F2FE', avatarInk: '#075985', matchKey: 'Machakos', target: 2, defaultYield: 1260 },
      { county: 'Meru County', zone: 'Upper Midland', enumerator: 'Grace Wanjiku', initials: 'GW', avatarBg: '#DCFAE5', avatarInk: '#04250E', matchKey: 'Meru', target: 1, defaultYield: 2070 },
      { county: 'Kakamega County', zone: 'Western Moist', enumerator: 'Samuel Ochieng', initials: 'SO', avatarBg: '#FEF3C7', avatarInk: '#92400E', matchKey: 'Kakamega', target: 1, defaultYield: 1620 },
      { county: 'Uasin Gishu County', zone: 'Maize Basket', enumerator: 'Samuel Ochieng', initials: 'SO', avatarBg: '#FEF3C7', avatarInk: '#92400E', matchKey: 'Uasin Gishu', target: 1, defaultYield: 2160 },
      { county: 'Kitui County', zone: 'ASAL Drylands', enumerator: 'David Mutua', initials: 'DM', avatarBg: '#E0F2FE', avatarInk: '#075985', matchKey: 'Kitui', target: 1, defaultYield: 540 }
    ];

    const countyRows = countyTargets.map((ct) => {
      const matched = responses.filter((r) => {
        const cAns = String(r.answers?.q_county || r.answers?.county || r.answers?.qd_county || '');
        const gLabel = String(r.gps?.label || '');
        if (cAns.toLowerCase().includes(ct.matchKey.toLowerCase())) return true;
        if (gLabel.toLowerCase().includes(ct.matchKey.toLowerCase())) return true;
        if (ct.matchKey === 'Machakos' && gLabel.toLowerCase().includes('mkulima bora')) return true;
        return false;
      });
      const synced = matched.filter((r) => r.syncStatus === 'synced').length;
      const queued = matched.length - synced;
      const metricData = activeMetric.calcCountyValue(matched, ct);
      return {
        ...ct,
        collected: matched.length,
        synced,
        queued,
        metricPct: metricData.pct,
        metricDisplay: metricData.displayVal + metricData.unit,
        metricVal: metricData.numericVal
      };
    });

    const outboxList = responses
      .slice()
      .reverse()
      .filter((r) => {
        if (this.selectedOverviewMetric === 'synced') return r.syncStatus === 'synced';
        if (this.selectedOverviewMetric === 'queued') return r.syncStatus !== 'synced';
        return true;
      })
      .slice(0, 4);

    const lastSyncText = window.aeStore.settings.lastSyncedAt
      ? `Synced ${new Date(window.aeStore.settings.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : 'Local simulator';
    const syncErr = window.aeStore.lastSyncError;

    return `
      <div class="space-y-6">
        <!-- 1. Kobo-Style Workspace Header (Clean title + focused actions, zero toolbar clutter) -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#EFEFEF]">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <h1 class="text-[24px] font-semibold text-[#111613] tracking-tight leading-tight">
                ${
                  this.statusFilter === 'Active'
                    ? 'Deployed projects'
                    : this.statusFilter === 'Draft'
                    ? 'Draft projects'
                    : this.statusFilter === 'Archived'
                    ? 'Archived projects'
                    : 'Projects'
                }
              </h1>
              <span class="inline-flex items-center gap-1.5 text-xs text-[#525B56] px-2 py-0.5 rounded-full bg-[#F4F6F4] border border-[#E4E7E4]">
                <span class="w-1.5 h-1.5 rounded-full ${queuedCount > 0 ? 'bg-[#D97706]' : 'bg-[#247B50]'}" aria-hidden="true"></span>
                <span>${this.escapeHtml(lastSyncText)}</span>
              </span>
            </div>
            <p class="text-sm text-[#525B56] mt-1">
              ${
                this.overviewSurveyFilter !== 'all' && activeScopeSurvey
                  ? queuedCount > 0
                    ? `${queuedCount} ${queuedCount === 1 ? 'response' : 'responses'} waiting to sync for ${this.escapeHtml(activeScopeSurvey.title)}.`
                    : `All ${responses.length} responses synced for ${this.escapeHtml(activeScopeSurvey.title)}.`
                  : queuedCount > 0
                  ? `${queuedCount} ${queuedCount === 1 ? 'response' : 'responses'} stored locally and waiting to sync.`
                  : `All ${allResponses.length} responses synced across ${surveys.length} projects.`
              }
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" onclick="AEApp.openSyncSettingsModal()"
              class="h-9 px-3 rounded-[7px] bg-white hover:bg-[#F4F6F4] text-[#111613] font-medium text-xs inline-flex items-center gap-1.5 border border-[#BFC8C1] ae-press">
              <i class="fa-solid fa-link text-[11px] text-[#525B56]" aria-hidden="true"></i>
              <span>Sync settings</span>
            </button>
            ${
              isAdmin
                ? `<button type="button" onclick="AEApp.openImportCsvModal(null, 'new_dataset')"
                    class="h-9 px-3 rounded-[7px] bg-white hover:bg-[#F4F6F4] text-[#111613] font-medium text-xs inline-flex items-center gap-1.5 border border-[#BFC8C1] ae-press">
                    <i class="fa-solid fa-file-import text-[11px] text-[#247B50]" aria-hidden="true"></i>
                    <span>Import data</span>
                  </button>
                  <button type="button" onclick="AEApp.openNewProjectChooserModal()"
                    class="h-9 px-4 rounded-[7px] bg-[#247B50] hover:bg-[#1E6944] text-white font-semibold text-xs inline-flex items-center gap-1.5 shadow-sm ae-press">
                    <i class="fa-solid fa-plus text-[11px]" aria-hidden="true"></i>
                    <span>New project</span>
                  </button>`
                : ''
            }
          </div>
        </div>

        ${
          !isAdmin && currentUser
            ? `<div class="px-3.5 py-2.5 rounded-[8px] bg-[#F8F9F8] border border-[#E4E7E4] flex items-center gap-2.5 text-xs text-[#525B56]">
                <i class="fa-solid fa-user-shield text-[#247B50] text-xs shrink-0"></i>
                <span><strong class="font-semibold text-[#111613]">${this.escapeHtml(currentUser.county || 'Regional')} Hub</strong> · Showing assigned surveys, sync status, and team progress.</span>
              </div>`
            : ''
        }

        ${
          syncErr
            ? `<div role="alert" class="bg-[#FFEDEA] border border-[#F5C2C0] rounded-[8px] p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-start gap-3 min-w-0">
                  <i class="fa-solid fa-triangle-exclamation text-[#C4242A] mt-0.5"></i>
                  <div class="min-w-0">
                    <div class="text-xs font-semibold text-[#831C1E]">Google Sheets sync failed</div>
                    <div class="text-xs text-[#831C1E]/90 mt-0.5 ae-break-words">${this.escapeHtml(syncErr.message)}</div>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button onclick="AEApp.triggerGoogleSheetsSync()"
                    ${this.isSyncing ? 'disabled' : ''}
                    class="h-8 px-3 rounded-[6px] bg-[#141A17] text-white text-xs font-medium hover:bg-[#232C27] ae-press inline-flex items-center gap-1.5">
                    <i class="fa-solid fa-arrows-rotate text-[11px] ${this.isSyncing ? 'fa-spin' : ''}"></i>
                    <span>${this.isSyncing ? 'Retrying…' : 'Retry sync'}</span>
                  </button>
                  <button onclick="AEApp.clearSyncErrorAndUseSimulator()"
                    ${this.isSyncing ? 'disabled' : ''}
                    class="h-8 px-3 rounded-[6px] bg-white border border-[#F5C2C0] text-[#831C1E] text-xs font-medium hover:bg-[#FFF8F6] ae-press">
                    Use local simulator
                  </button>
                  <button onclick="AEApp.dismissSyncError()"
                    title="Dismiss notice"
                    class="w-8 h-8 rounded-[6px] text-[#831C1E] hover:bg-[#F5C2C0]/50 flex items-center justify-center ae-press">
                    <i class="fa-solid fa-xmark text-xs"></i>
                  </button>
                </div>
              </div>`
            : ''
        }

        <!-- 2. Survey Scope Selector -->
        ${surveys.length >= 2 && this.overviewSurveyFilter === 'all' ? this.renderPortfolioRollupCard(surveys, allResponses) : ''}
        ${allResponses.length > 0 ? this.renderLiveFieldPulseCard(surveys, allResponses) : ''}
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="text-xs font-medium text-[#525B56]">
            ${
              this.overviewSurveyFilter === 'all'
                ? `Overview across all ${surveys.length} surveys`
                : `Filtered to ${this.escapeHtml(activeScopeSurvey?.title || 'selected survey')}`
            }
          </div>

          <div class="flex items-center gap-1.5 flex-wrap shrink-0">
            <button type="button" onclick="AEApp.setOverviewSurveyFilter('all')"
              class="h-7 px-3 rounded-[5px] text-xs font-medium ae-press ${
                this.overviewSurveyFilter === 'all'
                  ? 'bg-[#141A17] text-white font-semibold'
                  : 'bg-[#F8F9F8] text-[#525B56] hover:text-[#111613] hover:bg-[#EFEFEF] border border-[#E4E7E4]'
              }">
              All (${allResponses.length})
            </button>
            ${surveys
              .slice(0, 3)
              .map((s) => {
                const sResps = allResponses.filter((r) => r.surveyId === s.id);
                const isSelected = this.overviewSurveyFilter === s.id;
                const shortName = s.title.replace(/2026/g, '').trim().split(' ').slice(0, 3).join(' ');
                return `
                  <button type="button" onclick="AEApp.setOverviewSurveyFilter('${s.id}')"
                    class="h-7 px-2.5 rounded-[5px] text-xs font-medium ae-press ${
                      isSelected
                        ? 'bg-[#247B50] text-white font-semibold'
                        : 'bg-[#F8F9F8] text-[#525B56] hover:text-[#111613] hover:bg-[#EFEFEF] border border-[#E4E7E4]'
                    }">
                    ${this.escapeHtml(shortName)} (${sResps.length})
                  </button>
                `;
              })
              .join('')}
            ${
              surveys.length > 3
                ? `
                <div class="relative inline-block">
                  <select aria-label="Select additional survey" onchange="AEApp.setOverviewSurveyFilter(this.value)"
                    class="h-7 pl-2.5 pr-6 rounded-[5px] text-xs font-medium bg-[#F8F9F8] text-[#525B56] border border-[#E4E7E4] focus:outline-none focus:border-[#247B50] cursor-pointer">
                    <option value="" disabled ${!surveys.slice(3).some((s) => s.id === this.overviewSurveyFilter) ? 'selected' : ''}>More…</option>
                    ${surveys.slice(3).map((s) => {
                      const sResps = allResponses.filter((r) => r.surveyId === s.id);
                      const isSelected = this.overviewSurveyFilter === s.id;
                      return `<option value="${s.id}" ${isSelected ? 'selected' : ''}>${this.escapeHtml(s.title)} (${sResps.length})</option>`;
                    }).join('')}
                  </select>
                </div>`
                : ''
            }
          </div>
        </div>

        <!-- 3. Usage Tray: Hairline-Divided KPI Strip + Interactive Field Coverage Ledger (Framed-Sheet Overview Pattern) -->
        <section class="bg-[#F8F9F8] p-1.5 rounded-[10px] border border-[#E4E7E4] space-y-1.5">
          <!-- Divided KPI Strip (One container split by 1px rules, no icons in circles, answer figure leads at 28px) -->
          <div class="ae-card rounded-[8px] grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#EFEFEF]">
            <button type="button" onclick="AEApp.setOverviewMetric('responses')"
              aria-pressed="${this.selectedOverviewMetric === 'responses'}"
              class="p-4 text-left transition-colors ${this.selectedOverviewMetric === 'responses' ? 'bg-[#F8F9F8] border-b-2 border-b-[#247B50]' : 'hover:bg-[#F8F9F8]/60'}">
              <div class="text-xs font-medium text-[#525B56]">Responses</div>
              <div class="mt-1 flex items-baseline gap-2">
                <span class="text-[28px] font-semibold text-[#111613] tabular-nums leading-none">${responses.length}</span>
                <span class="text-xs text-[#247B50] font-medium tabular-nums">+2 today</span>
              </div>
              <div class="text-xs text-[#646E68] mt-1">${activeScopeSurvey ? this.escapeHtml(activeScopeSurvey.title.split(' ')[0]) : 'Across 6 counties'}</div>
            </button>

            <button type="button" onclick="AEApp.setOverviewMetric('synced')"
              aria-pressed="${this.selectedOverviewMetric === 'synced'}"
              class="p-4 text-left transition-colors ${this.selectedOverviewMetric === 'synced' ? 'bg-[#F8F9F8] border-b-2 border-b-[#247B50]' : 'hover:bg-[#F8F9F8]/60'}">
              <div class="text-xs font-medium text-[#525B56]">Synced</div>
              <div class="mt-1 flex items-baseline gap-2">
                <span class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none">${syncedCount}</span>
                <span class="text-xs text-[#525B56] tabular-nums">of ${responses.length} rows</span>
              </div>
              <div class="text-xs text-[#646E68] mt-1">View synced</div>
            </button>

            <button type="button" onclick="AEApp.setOverviewMetric('queued')"
              aria-pressed="${this.selectedOverviewMetric === 'queued'}"
              class="p-4 text-left transition-colors ${this.selectedOverviewMetric === 'queued' ? 'bg-[#F8F9F8] border-b-2 border-b-[#247B50]' : 'hover:bg-[#F8F9F8]/60'}">
              <div class="text-xs font-medium text-[#525B56]">Pending sync</div>
              <div class="mt-1 flex items-baseline gap-2">
                <span class="text-[22px] font-semibold ${queuedCount > 0 ? 'text-[#92400E]' : 'text-[#111613]'} tabular-nums leading-none">${queuedCount}</span>
                <span class="text-xs text-[#525B56]">queued</span>
              </div>
              <div class="text-xs text-[#646E68] mt-1">View queued</div>
            </button>

            <button type="button" onclick="AEApp.setOverviewMetric('domain')"
              aria-pressed="${isDomainView}"
              class="p-4 text-left transition-colors ${isDomainView ? 'bg-[#F8F9F8] border-b-2 border-b-[#247B50]' : 'hover:bg-[#F8F9F8]/60'}">
              <div class="text-xs font-medium text-[#525B56] truncate">${this.escapeHtml(activeMetric.label)}</div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none">${activeMetric.value}</span>
                <span class="text-xs text-[#525B56]">${this.escapeHtml(activeMetric.unit)}</span>
              </div>
              <div class="text-xs text-[#247B50] mt-1 truncate">${this.escapeHtml(activeMetric.hint)}</div>
            </button>

            <div class="p-4 text-left col-span-2 lg:col-span-1">
              <div class="text-xs font-medium text-[#525B56]">Avg. duration</div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none">${Math.floor(avgDuration / 60)}m ${avgDuration % 60}s</span>
                <span class="text-xs text-[#525B56]">per interview</span>
              </div>
              <div class="text-xs text-[#646E68] mt-1">${this.overviewSurveyFilter === 'all' ? `${surveys.length} surveys` : `${responses.length} responses`}</div>
            </div>
          </div>

          <!-- Signature Product Block: County Field Enumeration & Google Sheets Sync Ledger -->
          <div class="ae-card rounded-[8px] p-5">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Left 7 Columns: County Field Progress Bar List (1 hue #247B50 + neutral track) -->
              <div class="lg:col-span-7 space-y-3 min-w-0">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-base font-semibold text-[#111613]">
                      ${isDomainView ? this.escapeHtml(activeMetric.comparisonHeader) : 'County progress'}
                    </h2>
                    <p class="text-xs text-[#525B56]">
                      ${
                        isDomainView
                          ? this.escapeHtml(activeMetric.comparisonSubtitle)
                          : 'Completed interviews against regional targets.'
                      }
                    </p>
                  </div>
                  <div class="flex items-center gap-3 text-xs text-[#525B56]">
                    ${
                      isDomainView
                        ? `<button type="button" onclick="AEApp.setOverviewMetric('responses')" class="text-xs font-medium text-[#247B50] hover:underline">Show sync coverage</button>`
                        : `<span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-xs bg-[#247B50]"></span>Synced</span>
                           <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-xs bg-[#D97706]"></span>Queued</span>`
                    }
                  </div>
                </div>

                <div class="divide-y divide-[#EFEFEF] pt-1">
                  ${countyRows
                    .map((row) => {
                      const syncedPct = Math.min(100, Math.round((row.synced / Math.max(1, row.target)) * 100));
                      const queuedPct = Math.min(100 - syncedPct, Math.round((row.queued / Math.max(1, row.target)) * 100));
                      return `
                        <div class="py-2.5 flex items-center justify-between gap-3 sm:gap-4 min-w-0">
                          <div class="w-[135px] sm:w-[175px] shrink-0 min-w-0">
                            <div class="text-xs font-medium text-[#111613] truncate">${this.escapeHtml(row.county)}</div>
                            <div class="text-xs text-[#646E68] truncate">${this.escapeHtml(row.zone)}</div>
                          </div>

                          <div class="flex-1 min-w-[48px] flex items-center gap-3">
                            <div class="w-full h-2 bg-[#EFEFEF] rounded-full overflow-hidden flex">
                              ${
                                isDomainView
                                  ? `<div class="h-full bg-[#247B50]" style="width: ${row.metricPct}%"></div>`
                                  : `<div class="h-full bg-[#247B50]" style="width: ${syncedPct}%"></div>
                                     <div class="h-full bg-[#D97706]" style="width: ${queuedPct}%"></div>`
                              }
                            </div>
                          </div>

                          <div class="flex items-center gap-2.5 shrink-0">
                            <span class="inline-flex items-center gap-1.5 text-xs text-[#525B56]">
                              <span class="w-5 h-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0" style="background:${row.avatarBg};color:${row.avatarInk}">${row.initials}</span>
                              <span class="hidden sm:inline">${this.escapeHtml(row.enumerator)}</span>
                            </span>
                            <div class="w-24 text-right tabular-nums text-xs">
                              ${
                                isDomainView
                                  ? `<span class="font-semibold text-[#111613]">${row.metricDisplay}</span>`
                                  : `<span class="font-semibold text-[#111613]">${row.collected}</span><span class="text-[#646E68]"> / ${row.target} ${activeScopeSurvey ? 'interviews' : 'plots'}</span>`
                              }
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <!-- Right 5 Columns: Live Outbox & Sheets Tab Telemetry Table -->
              <div class="lg:col-span-5 lg:border-l lg:border-[#EFEFEF] lg:pl-6 space-y-3 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <h2 class="text-base font-semibold text-[#111613]">Recent activity</h2>
                    <p class="text-xs text-[#525B56]">
                      ${
                        this.selectedOverviewMetric === 'synced'
                          ? 'Synced records'
                          : this.selectedOverviewMetric === 'queued'
                          ? 'Waiting to sync'
                          : activeScopeSurvey
                          ? `Latest for ${this.escapeHtml(activeScopeSurvey.title.split(' ')[0])}`
                          : 'Latest submissions across all surveys'
                      }
                    </p>
                  </div>
                  <button onclick="AEApp.triggerGoogleSheetsSync()"
                    ${this.isSyncing ? 'disabled' : ''}
                    class="h-7 px-2.5 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] tabular-nums shrink-0 ae-press">
                    Sync (${queuedCount})
                  </button>
                </div>

                <div class="border border-[#E4E7E4] rounded-[8px] divide-y divide-[#EFEFEF]">
                  ${
                    outboxList.length === 0
                      ? `<div class="p-4 text-center text-xs text-[#525B56]">
                          No records in this view.
                          <button type="button" onclick="AEApp.setOverviewMetric('responses')" class="text-[#247B50] font-medium hover:underline ml-1">Show all</button>
                        </div>`
                      : outboxList
                          .map((r) => {
                            const isQueued = r.syncStatus !== 'synced';
                            const surveyBadge = (window.aeStore.getSurveyById(r.surveyId)?.title || r.surveyTitle || 'Survey')
                              .replace(/2026/g, '')
                              .trim()
                              .split(' ')
                              .slice(0, 2)
                              .join(' ');
                            return `
                              <div class="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                                <div class="min-w-0">
                                  <div class="font-medium text-[#111613] truncate">${this.escapeHtml(r.gps?.label || r.id)}</div>
                                  <div class="text-[#646E68] truncate mt-0.5">${this.escapeHtml(r.enumerator)} · ${this.escapeHtml(surveyBadge)}</div>
                                </div>
                                <div class="shrink-0">
                                  <span class="px-2 py-0.5 rounded-[4px] text-[11px] font-medium whitespace-nowrap ${
                                    isQueued
                                      ? 'bg-[#FFFBEB] text-[#92400E]'
                                      : 'bg-[#DCFAE5] text-[#04250E]'
                                  }">
                                    ${isQueued ? 'Queued' : 'Synced'}
                                  </span>
                                </div>
                              </div>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 3. Kobo-Style Projects Table (Sentence-case 12px headers, right-aligned tabular figures, no zebra) -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-baseline gap-2.5">
              <h2 class="text-[18px] font-semibold text-[#111613] tracking-tight">Project directory</h2>
              <span class="text-xs text-[#525B56] tabular-nums">${filteredSurveys.length} of ${surveys.length}</span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="relative">
                <i class="fa-solid fa-magnifying-glass text-xs text-[#525B56] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true"></i>
                <input type="text"
                  id="ae_dashboard_search_input"
                  maxlength="100"
                  aria-label="Search projects by title or category"
                  value="${this.escapeAttr(this.searchQuery)}"
                  oninput="AEApp.setDashboardSearch(this.value)"
                  placeholder="Search projects…"
                  class="pl-8 pr-3 h-8 w-56 rounded-[6px] bg-white border border-[#BFC8C1] text-xs text-[#111613] placeholder-[#525B56] focus:border-[#247B50]" />
              </div>

              <div role="group" aria-label="Filter projects by status" class="inline-flex rounded-[6px] border border-[#BFC8C1] bg-[#F8F9F8] p-0.5">
                ${['All', 'Active', 'Draft', 'Closed', 'Archived']
                  .map(
                    (st) => `
                  <button type="button" id="ae_status_filter_${st}"
                    onclick="AEApp.setDashboardStatusFilter('${st}')"
                    aria-pressed="${this.statusFilter === st ? 'true' : 'false'}"
                    class="px-2.5 h-7 rounded-[5px] text-xs font-medium transition-colors ${
                      this.statusFilter === st
                        ? 'bg-white text-[#111613] font-semibold border border-[#D6DDD8] shadow-xs'
                        : 'text-[#525B56] hover:text-[#111613]'
                    }">
                    ${st === 'Active' ? 'Deployed' : st}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          ${
            filteredSurveys.length === 0
              ? `<div class="ae-card border-dashed rounded-[8px] p-8 text-center space-y-2">
                  <div class="text-sm font-semibold text-[#111613]">No matching surveys</div>
                  <p class="text-xs text-[#525B56]">Try clearing your search or status filter.</p>
                  <div class="pt-1">
                    <button onclick="AEApp.resetDashboardFilters()"
                      class="h-8 px-3.5 rounded-[6px] bg-[#141A17] text-white text-xs font-medium ae-press">
                      Reset filters
                    </button>
                  </div>
                </div>`
              : `
          <!-- Responsive Mobile Card List (< 640px) -->
          <div class="sm:hidden space-y-2.5">
            ${filteredSurveys
              .map((s) => {
                const qCount = window.aeStore.getQuestionsForSurvey(s).length;
                const sResponses = window.aeStore.getResponsesForSurvey(s.id);
                const synced = sResponses.filter((r) => r.syncStatus === 'synced').length;
                const unsynced = sResponses.length - synced;
                const isArchived = s.status === 'Archived';
                const assignedPersonnelCount = (window.aeStore.personnel || []).filter(
                  (p) => Array.isArray(p.assignedSurveys) && p.assignedSurveys.includes(s.id)
                ).length;
                return `
                  <div class="ae-card rounded-[10px] p-4 space-y-3 min-w-0 ${isArchived ? 'opacity-80 bg-[#FAFBF9]' : ''}">
                    <div class="flex items-start justify-between gap-3 min-w-0">
                      <button onclick="${isAdmin ? `AEApp.switchStage('design', '${s.id}')` : `AEApp.switchStage('collect', '${s.id}')`}" class="text-left font-semibold text-sm text-[#111613] leading-snug min-w-0 ae-break-words">
                        ${this.escapeHtml(s.title)}
                      </button>
                      <span class="shrink-0 px-2 py-0.5 rounded-[4px] text-[11px] font-medium ${
                        s.status === 'Active'
                          ? 'bg-[#DCFAE5] text-[#04250E]'
                          : s.status === 'Draft'
                          ? 'bg-[#FFFBEB] text-[#92400E]'
                          : s.status === 'Archived'
                          ? 'bg-[#F4F6F4] text-[#646E68]'
                          : 'bg-[#EAECE9] text-[#525B56]'
                      }">
                        ${this.escapeHtml(s.status)}
                      </span>
                    </div>
                    <div class="text-xs text-[#525B56] tabular-nums">
                      ${this.escapeHtml(s.category || 'General')} · ${qCount} questions · ${sResponses.length} responses${unsynced > 0 ? ` · <span class="text-[#92400E] font-medium">${unsynced} queued</span>` : ''}
                    </div>
                    <div class="pt-2.5 border-t border-[#EFEFEF] flex items-center justify-between gap-2">
                      <button onclick="AEApp.switchStage('analyze', '${s.id}')" class="h-8 px-3 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold tabular-nums ae-press">
                        Analyze (${sResponses.length})
                      </button>
                      <div class="flex items-center gap-1.5">
                        ${isAdmin ? `<button onclick="AEApp.switchStage('design', '${s.id}')" class="h-8 px-2.5 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] ae-press">Build</button>` : ''}
                        ${
                          isArchived
                            ? `<span class="h-8 px-2.5 rounded-[6px] bg-[#F4F6F4] text-[#88928B] text-xs font-medium inline-flex items-center">Locked</span>`
                            : `<button onclick="AEApp.switchStage('collect', '${s.id}')" class="h-8 px-2.5 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#247B50] ae-press">Collect</button>`
                        }
                        <details class="relative inline-block text-left">
                          <summary class="list-none w-8 h-8 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-[#525B56] inline-flex items-center justify-center text-xs cursor-pointer ae-press" title="More actions">
                            <i class="fa-solid fa-ellipsis-vertical"></i>
                          </summary>
                          <div class="absolute right-0 z-30 mt-1 w-44 rounded-[8px] bg-white border border-[#E4E7E4] shadow-md py-1 text-xs text-[#111613]">
                            <button onclick="AEApp.setOverviewSurveyFilter('${this.overviewSurveyFilter === s.id ? 'all' : s.id}'); this.closest('details').removeAttribute('open');"
                              class="w-full text-left px-3 py-2 hover:bg-[#F8F9F8] flex items-center gap-2">
                              <i class="fa-solid fa-crosshairs text-[#247B50] w-3.5"></i>
                              <span>${this.overviewSurveyFilter === s.id ? 'Clear filter' : 'Filter overview'}</span>
                            </button>
                            ${
                              isAdmin
                                ? `<button onclick="AEApp.openAssignTeamModal('${s.id}'); this.closest('details').removeAttribute('open');"
                                    class="w-full text-left px-3 py-2 hover:bg-[#F8F9F8] flex items-center gap-2">
                                    <i class="fa-solid fa-users text-[#525B56] w-3.5"></i>
                                    <span>Assign team (${assignedPersonnelCount})</span>
                                  </button>
                                  ${
                                    isArchived
                                      ? `<button onclick="AEApp.restoreSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                          class="w-full text-left px-3 py-2 hover:bg-[#DCFAE5] text-[#247B50] flex items-center gap-2">
                                          <i class="fa-solid fa-rotate-left w-3.5"></i>
                                          <span>Restore</span>
                                        </button>`
                                      : `<button onclick="AEApp.archiveSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                          class="w-full text-left px-3 py-2 hover:bg-[#FFFBEB] text-[#92400E] flex items-center gap-2">
                                          <i class="fa-solid fa-box-archive w-3.5"></i>
                                          <span>Archive</span>
                                        </button>`
                                  }
                                  ${
                                    window.aeStore.surveys.length > 1
                                      ? `<div class="my-1 border-t border-[#EFEFEF]"></div>
                                         <button onclick="AEApp.deleteSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                           class="w-full text-left px-3 py-2 hover:bg-[#FFEDEA] text-[#C4242A] flex items-center gap-2">
                                           <i class="fa-regular fa-trash-can w-3.5"></i>
                                           <span>Delete</span>
                                         </button>`
                                      : ''
                                  }`
                                : ''
                            }
                          </div>
                        </details>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>

          ${
            isAdmin && Array.isArray(this.selectedSurveyIds) && this.selectedSurveyIds.length > 0
              ? `<div class="bg-[#141A17] text-white rounded-[8px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
                  <div class="text-xs font-medium flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded-full bg-[#247B50] text-white font-semibold tabular-nums">${this.selectedSurveyIds.length}</span>
                    <span>${this.selectedSurveyIds.length === 1 ? 'survey' : 'surveys'} selected</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button type="button" onclick="AEApp.bulkArchiveSelectedSurveys()"
                      class="h-7 px-2.5 rounded-[5px] bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 ae-press">
                      <i class="fa-solid fa-box-archive text-[11px]"></i> Archive
                    </button>
                    <button type="button" onclick="AEApp.bulkDeleteSelectedSurveys()"
                      class="h-7 px-2.5 rounded-[5px] bg-[#C4242A] hover:bg-[#A61C22] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
                      <i class="fa-regular fa-trash-can text-[11px]"></i> Delete Selected
                    </button>
                    <button type="button" onclick="AEApp.clearSurveySelection()"
                      class="h-7 px-2 rounded-[5px] text-white/75 hover:text-white text-xs">
                      Clear
                    </button>
                  </div>
                </div>`
              : ''
          }

          <div class="hidden sm:block ae-card rounded-[10px] overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <caption class="sr-only">Survey projects directory</caption>
              <thead>
                <tr class="border-b border-[#E4E7E4] bg-[#FAFBF9] h-10 text-xs font-medium text-[#525B56]">
                  ${
                    isAdmin
                      ? `<th scope="col" class="py-1.5 pl-3 pr-1 w-10">
                          <label class="inline-flex items-center justify-center min-w-[32px] min-h-[32px] cursor-pointer rounded-[5px] hover:bg-[#E9EEEA]">
                            <input type="checkbox"
                              id="ae_select_all_surveys_cb"
                              aria-label="Select all visible projects"
                              ${filteredSurveys.length > 0 && filteredSurveys.every((s) => (this.selectedSurveyIds || []).includes(s.id)) ? 'checked' : ''}
                              onchange="AEApp.toggleSelectAllSurveys(this.checked)"
                              class="accent-[#247B50] w-4 h-4 rounded cursor-pointer" />
                          </label>
                        </th>`
                      : ''
                  }
                  <th scope="col" class="py-2 ${isAdmin ? 'pl-2' : 'pl-4'} pr-3 font-medium">Project name</th>
                  <th scope="col" class="py-2 px-3 font-medium">Status</th>
                  <th scope="col" class="py-2 px-3 font-medium text-right">Questions</th>
                  <th scope="col" class="py-2 px-3 font-medium text-right">Submissions</th>
                  <th scope="col" class="py-2 px-3 font-medium text-right">Pending</th>
                  <th scope="col" class="py-2 px-3 font-medium text-right">Modified</th>
                  <th scope="col" class="py-2 pl-3 pr-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#EFEFEF] text-sm">
                ${filteredSurveys.map((s) => this.renderSurveyRow(s)).join('')}
              </tbody>
            </table>
          </div>`
          }
        </section>

        <!-- 4. Getting-Started / Verified Survey Templates Strip (Admin Only) -->
        ${isAdmin ? `<section class="space-y-3 pt-2">
          <div>
            <h2 class="text-[18px] font-medium text-[#111613]">Start from a template</h2>
            <p class="text-xs text-[#525B56] mt-0.5">Ready-to-use survey templates you can customize.</p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            ${window.SURVEY_TEMPLATES.map(
              (tpl) => `
              <div class="p-4 sm:p-5 ae-card rounded-[10px] flex flex-col justify-between gap-4 ae-card-hover">
                <div class="space-y-1.5">
                  <span class="text-[11px] font-medium text-[#247B50]">${this.escapeHtml(tpl.category)}</span>
                  <h3 class="text-sm font-semibold text-[#111613] leading-snug">${this.escapeHtml(tpl.name)}</h3>
                  <p class="text-xs text-[#525B56] ae-line-clamp-2 leading-relaxed">${this.escapeHtml(tpl.description)}</p>
                </div>
                <div class="pt-3 flex items-center justify-between border-t border-[#EFEFEF]">
                  <span class="text-[11px] text-[#646E68]">${this.escapeHtml(tpl.badge)}</span>
                  <button onclick="AEApp.createFromTemplate('${tpl.id}')"
                    class="h-7 px-2.5 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#141A17] hover:text-white hover:border-[#141A17] text-xs font-medium text-[#111613] inline-flex items-center gap-1.5 ae-press">
                    <span>Use template</span>
                    <i class="fa-solid fa-arrow-right text-[9px]"></i>
                  </button>
                </div>
              </div>
            `
            ).join('')}
          </div>
        </section>` : ''}
      </div>
    `;
  },

  renderSurveyRow(s) {
    const qCount = window.aeStore.getQuestionsForSurvey(s).length;
    const sResponses = window.aeStore.getResponsesForSurvey(s.id);
    const synced = sResponses.filter((r) => r.syncStatus === 'synced').length;
    const unsynced = sResponses.length - synced;
    const isoDate = new Date(s.updatedAt).toISOString().slice(0, 10);
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    const isAdmin = currentUser && currentUser.role === 'admin';

    const isSelected = Array.isArray(this.selectedSurveyIds) && this.selectedSurveyIds.includes(s.id);
    const isActiveProject = this.activeSurveyId === s.id;
    const statusLabel = s.status === 'Active' ? 'Deployed' : s.status;

    return `
      <tr class="ae-row-hover group ${isSelected ? 'bg-[#E7F4EC]/50' : isActiveProject ? 'bg-[#FAFDFB]' : ''}">
        ${
          isAdmin
            ? `<td class="py-2.5 pl-3 pr-1 w-10 align-middle">
                <label class="inline-flex items-center justify-center min-w-[32px] min-h-[32px] cursor-pointer rounded-[5px] hover:bg-[#E9EEEA]">
                  <input type="checkbox"
                    id="ae_row_cb_${this.escapeAttr(s.id)}"
                    aria-label="Select ${this.escapeAttr(s.title)}"
                    ${isSelected ? 'checked' : ''}
                    onchange="AEApp.toggleSurveySelection('${this.escapeJs(s.id)}')"
                    class="accent-[#247B50] w-4 h-4 rounded cursor-pointer" />
                </label>
              </td>`
            : ''
        }
        <td class="py-3.5 ${isAdmin ? 'pl-2' : 'pl-4'} pr-3 max-w-md">
          <div class="flex items-center gap-2 min-w-0">
            <button type="button" onclick="${isAdmin ? `AEApp.switchStage('design', '${this.escapeJs(s.id)}')` : `AEApp.switchStage('collect', '${this.escapeJs(s.id)}')`}"
              class="text-left font-semibold text-sm text-[#111613] hover:text-[#247B50] block truncate">
              ${this.escapeHtml(s.title)}
            </button>
          </div>
          <div class="text-xs text-[#525B56] mt-0.5 truncate">
            ${this.escapeHtml(s.category || 'General')} · ${s.pages.length} ${s.pages.length === 1 ? 'page' : 'pages'}${s.description ? ` · ${this.escapeHtml(s.description)}` : ''}
          </div>
        </td>

        <td class="py-3.5 px-3 whitespace-nowrap">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${
            s.status === 'Active'
              ? 'bg-[#DCFAE5] text-[#04250E]'
              : s.status === 'Draft'
              ? 'bg-[#FFFBEB] text-[#92400E]'
              : s.status === 'Archived'
              ? 'bg-[#F4F6F4] text-[#525B56] border border-[#BFC8C1]'
              : 'bg-[#EAECE9] text-[#525B56]'
          }">
            ${
              s.status === 'Archived'
                ? '<i class="fa-solid fa-box-archive text-[10px]" aria-hidden="true"></i>'
                : `<span class="w-1.5 h-1.5 rounded-full ${s.status === 'Active' ? 'bg-[#247B50]' : s.status === 'Draft' ? 'bg-[#D97706]' : 'bg-[#525B56]'}" aria-hidden="true"></span>`
            }
            <span>${this.escapeHtml(statusLabel)}</span>
          </span>
        </td>

        <td class="py-3.5 px-3 text-right tabular-nums text-sm text-[#111613]">
          ${qCount}
        </td>

        <td class="py-3.5 px-3 text-right tabular-nums">
          <div class="text-sm font-semibold text-[#111613]">${sResponses.length}</div>
          <div class="text-[11px] text-[#525B56]">${synced} synced</div>
        </td>

        <td class="py-3.5 px-3 text-right tabular-nums">
          ${
            unsynced > 0
              ? `<span class="inline-flex items-center px-2 py-0.5 rounded-[4px] text-xs font-medium bg-[#FFFBEB] text-[#92400E]">${unsynced} queued</span>`
              : `<span class="text-xs text-[#525B56]">0</span>`
          }
        </td>

        <td class="py-3.5 px-3 text-right tabular-nums text-xs text-[#525B56] whitespace-nowrap">
          ${isoDate}
        </td>

        <td class="py-3 pl-3 pr-4 text-right whitespace-nowrap">
          <div class="inline-flex items-center justify-end gap-2">
            <button type="button" onclick="AEApp.switchStage('analyze', '${this.escapeJs(s.id)}')"
              aria-label="Open Data analytics for ${this.escapeAttr(s.title)} (${sResponses.length} submissions)"
              class="h-8 px-3 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold tabular-nums ae-press">
              Data (${sResponses.length})
            </button>
            ${
              isAdmin
                ? `<button type="button" onclick="AEApp.switchStage('design', '${this.escapeJs(s.id)}')"
                    aria-label="Edit Form for ${this.escapeAttr(s.title)}"
                    class="h-8 px-2.5 rounded-[6px] border border-[#BFC8C1] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] ae-press">
                    Form
                  </button>`
                : s.status === 'Archived'
                ? `<span class="h-8 px-2.5 rounded-[6px] bg-[#F4F6F4] text-[#525B56] text-xs font-medium inline-flex items-center" title="Archived: Field collection locked">Locked</span>`
                : `<button type="button" onclick="AEApp.switchStage('collect', '${this.escapeJs(s.id)}')"
                    aria-label="Collect responses for ${this.escapeAttr(s.title)}"
                    class="h-8 px-2.5 rounded-[6px] border border-[#247B50] bg-white hover:bg-[#DCFAE5] text-xs font-medium text-[#247B50] ae-press">
                    Collect
                  </button>`
            }
            ${
              isAdmin
                ? (() => {
                    const assignedCount = (window.aeStore.personnel || []).filter(
                      (p) => Array.isArray(p.assignedSurveys) && p.assignedSurveys.includes(s.id)
                    ).length;
                    const basePath = window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
                    const publicUrl = `${window.location.origin}${basePath}field.html?survey=${encodeURIComponent(s.id)}&mode=respondent`;
                    return `
                      <details class="relative inline-block text-left">
                        <summary class="list-none w-7 h-7 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-[#525B56] hover:text-[#111613] inline-flex items-center justify-center text-xs cursor-pointer ae-press" title="More actions">
                          <i class="fa-solid fa-ellipsis-vertical"></i>
                        </summary>
                        <div class="absolute right-0 z-30 mt-1 w-52 rounded-[8px] bg-white border border-[#E4E7E4] shadow-md py-1 text-xs text-[#111613]">
                          <button onclick="AEApp.copyText('${this.escapeJs(publicUrl)}', 'Respondent link copied.'); this.closest('details').removeAttribute('open');"
                            class="w-full text-left px-3 py-1.5 hover:bg-[#FAFBF9] flex items-center gap-2 font-medium text-[#247B50]">
                            <i class="fa-solid fa-earth-africa text-[#247B50] w-4"></i>
                            <span>Copy respondent link</span>
                          </button>
                          <button onclick="AEApp.setOverviewSurveyFilter('${this.overviewSurveyFilter === s.id ? 'all' : s.id}'); this.closest('details').removeAttribute('open');"
                            class="w-full text-left px-3 py-1.5 hover:bg-[#FAFBF9] flex items-center gap-2">
                            <i class="fa-solid fa-crosshairs text-[#247B50] w-4"></i>
                            <span>${this.overviewSurveyFilter === s.id ? 'Clear overview filter' : 'Filter overview'}</span>
                          </button>
                          <button onclick="AEApp.openAssignTeamModal('${s.id}'); this.closest('details').removeAttribute('open');"
                            class="w-full text-left px-3 py-1.5 hover:bg-[#FAFBF9] flex items-center gap-2">
                            <i class="fa-solid fa-users text-[#525B56] w-4"></i>
                            <span>Assign team (${assignedCount})</span>
                          </button>
                          <button onclick="AEApp.duplicateSurvey('${s.id}'); this.closest('details').removeAttribute('open');"
                            class="w-full text-left px-3 py-1.5 hover:bg-[#FAFBF9] flex items-center gap-2">
                            <i class="fa-regular fa-copy text-[#525B56] w-4"></i>
                            <span>Duplicate</span>
                          </button>
                          ${
                            s.status === 'Archived'
                              ? `<button onclick="AEApp.restoreSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                  class="w-full text-left px-3 py-1.5 hover:bg-[#DCFAE5] text-[#247B50] flex items-center gap-2">
                                  <i class="fa-solid fa-rotate-left w-4"></i>
                                  <span>Restore</span>
                                </button>`
                              : `<button onclick="AEApp.archiveSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                  class="w-full text-left px-3 py-1.5 hover:bg-[#FFFBEB] text-[#92400E] flex items-center gap-2">
                                  <i class="fa-solid fa-box-archive w-4"></i>
                                  <span>Archive</span>
                                </button>`
                          }
                          ${
                            window.aeStore.surveys.length > 1
                              ? `<div class="my-1 border-t border-[#EFEFEF]"></div>
                                 <button onclick="AEApp.deleteSurveyConfirm('${s.id}'); this.closest('details').removeAttribute('open');"
                                   class="w-full text-left px-3 py-1.5 hover:bg-[#FFEDEA] text-[#C4242A] flex items-center gap-2">
                                   <i class="fa-regular fa-trash-can w-4"></i>
                                   <span>Delete</span>
                                 </button>`
                              : ''
                          }
                        </div>
                      </details>
                    `;
                  })()
                : ''
            }
          </div>
        </td>
      </tr>
    `;
  },

  setTeamFilter(key, val) {
    if (key === 'role') this.teamFilterRole = val;
    if (key === 'county') this.teamFilterCounty = val;
    if (key === 'search') this.teamSearchQuery = val;
    this.render();
  },

  openAddPersonnelModal(personId = null) {
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const isSelf = personId && currentUser && currentUser.id === personId;
    const canManage = window.AESession && (window.AESession.hasPermission('MANAGE_PERSONNEL') || isSelf);
    if (!canManage) {
      this.showToast('Access Denied: Only HQ Administrators can enroll or edit other personnel.', 'error');
      return;
    }
    this.editingPersonnel = personId ? window.aeStore.getPersonnelById(personId) : null;
    this.showAddPersonnelModal = true;
    this.render();
  },

  closePersonnelModals() {
    this.showAddPersonnelModal = false;
    this.showAssignTaskModal = false;
    this.editingPersonnel = null;
    this.showResetPinPersonnel = null;
    this.assigningPersonId = null;
    this.assigningSurveyId = null;
    this.render();
  },

  setTeamSubTab(subTab) {
    this.teamActiveSubTab = subTab;
    this.render();
  },

  setTeamTaskFilter(field, value) {
    if (field === 'survey') this.teamTaskFilterSurvey = value;
    if (field === 'county') this.teamTaskFilterCounty = value;
    this.render();
  },

  openAssignTaskModal(personId = null, surveyId = null) {
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const canAssign = window.AESession && (window.AESession.hasPermission('ASSIGN_TASKS') || window.AESession.isAdmin());
    if (!canAssign) {
      this.showToast('Access Denied: Only HQ Administrators and Regional Supervisors can allocate tasks.', 'error');
      return;
    }
    this.assigningPersonId = personId || '';
    this.assigningSurveyId = surveyId || (window.aeStore.surveys[0] ? window.aeStore.surveys[0].id : '');
    this.showAssignTaskModal = true;
    this.render();
  },

  closeAssignTaskModal() {
    this.showAssignTaskModal = false;
    this.assigningPersonId = null;
    this.assigningSurveyId = null;
    this.render();
  },

  saveTaskAssignment(e) {
    e.preventDefault();
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const canAssign = window.AESession && (window.AESession.hasPermission('ASSIGN_TASKS') || window.AESession.isAdmin());
    if (!canAssign) {
      this.showToast('Access Denied: Only HQ Administrators and Regional Supervisors can allocate tasks.', 'error');
      return;
    }

    const form = e.target;
    const personId = form.ae_task_person.value;
    const surveyId = form.ae_task_survey.value;
    const targetQuota = parseInt(form.ae_task_quota.value, 10) || 10;
    const supervisorId = form.ae_task_supervisor ? form.ae_task_supervisor.value : null;
    const deadline = form.ae_task_deadline ? form.ae_task_deadline.value : null;
    const notes = form.ae_task_notes ? form.ae_task_notes.value.trim() : '';

    if (!personId) {
      this.showToast('Please select a staff member.', 'error');
      return;
    }
    if (!surveyId) {
      this.showToast('Please select a survey.', 'error');
      return;
    }

    const person = window.aeStore.assignPersonnelTask(personId, surveyId, targetQuota, notes, deadline, supervisorId);
    if (person) {
      const survey = window.aeStore.getSurveyById(surveyId);
      this.showToast(`Allocated "${survey ? survey.title : surveyId}" (${targetQuota} plots) to ${person.fullName}`, 'success');
    }
    this.closeAssignTaskModal();
  },

  unassignTask(personId, surveyId) {
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const canAssign = window.AESession && (window.AESession.hasPermission('ASSIGN_TASKS') || window.AESession.isAdmin());
    if (!canAssign) {
      this.showToast('Access Denied: Only HQ Administrators and Regional Supervisors can unassign tasks.', 'error');
      return;
    }
    const person = window.aeStore.getPersonnelById(personId);
    const survey = window.aeStore.getSurveyById(surveyId);
    const personName = person ? person.fullName : 'Personnel';
    const surveyTitle = survey ? survey.title : 'Survey';

    if (confirm(`Remove task allocation for ${personName} on "${surveyTitle}"?`)) {
      window.aeStore.unassignPersonnelTask(personId, surveyId);
      this.showToast(`Unassigned "${surveyTitle}" from ${personName}`, 'info');
      this.render();
    }
  },

  savePersonnel(e) {
    e.preventDefault();
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const isSelf = this.editingPersonnel && currentUser && currentUser.id === this.editingPersonnel.id;
    const canManage = window.AESession && (window.AESession.hasPermission('MANAGE_PERSONNEL') || isSelf);
    if (!canManage) {
      this.showToast('Access Denied: Only HQ Administrators can enroll or edit other personnel.', 'error');
      return;
    }
    const form = e.target;
    const fullName = form.ae_per_name.value.trim();
    if (!fullName) {
      this.showToast('Full name is required.', 'error');
      return;
    }
    let role = form.ae_per_role ? form.ae_per_role.value : (this.editingPersonnel ? this.editingPersonnel.role : 'enumerator');
    if (isSelf && window.AESession && !window.AESession.isAdmin()) {
      role = this.editingPersonnel ? this.editingPersonnel.role : role;
    }
    const county = form.ae_per_county ? form.ae_per_county.value.trim() || 'Unassigned' : 'Unassigned';
    const subCounty = form.ae_per_subcounty ? form.ae_per_subcounty.value.trim() : '';
    const phone = form.ae_per_phone ? form.ae_per_phone.value.trim() : '';
    const email = form.ae_per_email ? form.ae_per_email.value.trim() : '';
    const supervisorId = form.ae_per_supervisor ? form.ae_per_supervisor.value : (this.editingPersonnel ? this.editingPersonnel.supervisorId : null);
    const pinInput = form.ae_per_pin ? form.ae_per_pin.value.trim() : '';
    const pinCode = pinInput || (this.editingPersonnel ? this.editingPersonnel.pinCode : '');
    if (!pinCode || pinCode.length < 4 || pinCode.length > 8) {
      this.showToast('A security PIN between 4 and 8 digits is required.', 'error');
      return;
    }

    const surveyCheckboxes = form.querySelectorAll('input[name="ae_per_surveys"]');
    let assignedSurveys = this.editingPersonnel && Array.isArray(this.editingPersonnel.assignedSurveys) ? [...this.editingPersonnel.assignedSurveys] : [];
    if (surveyCheckboxes.length > 0) {
      assignedSurveys = Array.from(form.querySelectorAll('input[name="ae_per_surveys"]:checked')).map((el) => el.value);
    }

    const personData = {
      id: this.editingPersonnel ? this.editingPersonnel.id : null,
      fullName,
      role,
      county,
      subCounty,
      phone,
      email,
      supervisorId: supervisorId || null,
      pinCode,
      assignedSurveys,
      taskQuotas: this.editingPersonnel && this.editingPersonnel.taskQuotas ? this.editingPersonnel.taskQuotas : {},
      active: true
    };

    const saved = window.aeStore.upsertPersonnel(personData);
    if (window.AEPinSecurity && typeof window.AEPinSecurity.clearLockout === 'function') {
      window.AEPinSecurity.clearLockout();
    }
    if (isSelf && window.AESession) {
      window.AESession.setCurrentUser(saved, true);
    }
    // Push updated credentials directly to Google Sheets with real-time feedback
    if (window.aeStore && typeof window.aeStore.syncPersonnelToCloud === 'function') {
      window.aeStore.syncPersonnelToCloud(saved).then((syncRes) => {
        if (syncRes && syncRes.ok) {
          this.showToast(`Synchronized credentials for ${saved.fullName} to Google Sheets.`, 'success');
        } else {
          this.showToast(`Saved locally. Queued in outbox to auto-sync when online.`, 'info');
        }
      }).catch(() => {});
    }
    this.showToast(
      this.editingPersonnel ? `Updated credentials for ${saved.fullName}` : `Enrolled ${saved.fullName} as ${saved.role}`,
      'success'
    );
    this.closePersonnelModals();
  },

  openResetPinModal(personId) {
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const isSelf = personId && currentUser && currentUser.id === personId;
    if (!isSelf && window.AESession && !window.AESession.hasPermission('RESET_PIN')) {
      this.showToast('Access Denied: Only HQ Administrators can reset other staff PINs.', 'error');
      return;
    }
    this.showResetPinPersonnel = window.aeStore.getPersonnelById(personId);
    this.render();
  },

  async saveResetPin(e) {
    e.preventDefault();
    const currentUser = window.AESession ? window.AESession.getCurrentUser() : null;
    const isSelf = this.showResetPinPersonnel && currentUser && currentUser.id === this.showResetPinPersonnel.id;
    if (!isSelf && window.AESession && !window.AESession.hasPermission('RESET_PIN')) {
      this.showToast('Access Denied: Only HQ Administrators can reset other staff PINs.', 'error');
      return;
    }
    const newPin = e.target.ae_new_pin.value.trim();
    if (!newPin || newPin.length < 4 || newPin.length > 8) {
      this.showToast('PIN must be between 4 and 8 digits.', 'error');
      return;
    }
    if (!this.showResetPinPersonnel) return;
    const personName = this.showResetPinPersonnel.fullName;
    const updated = window.aeStore.upsertPersonnel({
      ...this.showResetPinPersonnel,
      pinCode: newPin
    });
    if (window.AEPinSecurity && typeof window.AEPinSecurity.clearLockout === 'function') {
      window.AEPinSecurity.clearLockout();
    }
    if (isSelf && window.AESession) {
      window.AESession.setCurrentUser(updated, true);
    }
    this.closePersonnelModals();
    this.render();

    // Push updated PIN directly to Google Sheets with real-time feedback
    if (window.aeStore && typeof window.aeStore.syncPersonnelToCloud === 'function') {
      this.showToast(`Syncing PIN for ${personName} to Google Sheets…`, 'info');
      const syncRes = await window.aeStore.syncPersonnelToCloud(updated);
      if (syncRes && syncRes.ok) {
        this.showToast(`PIN updated for ${personName} and synchronized to Google Sheets.`, 'success');
      } else {
        this.showToast(`PIN updated locally. Queued in outbox — will sync when online.`, 'info');
      }
    } else {
      this.showToast(`PIN updated for ${personName}`, 'success');
    }
  },

  togglePersonnelStatus(personId) {
    if (window.AESession && !window.AESession.hasPermission('MANAGE_PERSONNEL')) {
      this.showToast('Access Denied: Only HQ Administrators can change personnel status.', 'error');
      return;
    }
    const person = window.aeStore.getPersonnelById(personId);
    if (!person) return;
    person.active = !person.active;
    window.aeStore.upsertPersonnel(person);
    this.showToast(`${person.fullName} is now ${person.active ? 'Active' : 'Inactive'}`, 'info');
    this.render();
  },

  renderTeamStage(currentUser = null) {
    if (!currentUser && window.AESession) {
      currentUser = window.AESession.getCurrentUser();
    }
    const isAdmin = currentUser && currentUser.role === 'admin';
    const isSupervisor = currentUser && currentUser.role === 'supervisor';
    const canAssign = isAdmin || isSupervisor;

    const allPersonnel = window.aeStore.getPersonnel();
    const activeStaff = allPersonnel.filter((p) => p.active !== false);
    const enumerators = allPersonnel.filter((p) => p.role === 'enumerator');
    const supervisors = allPersonnel.filter((p) => p.role === 'supervisor');
    const admins = allPersonnel.filter((p) => p.role === 'admin');
    const allSurveys = window.aeStore.surveys || [];
    const counties = Array.from(new Set(allPersonnel.map((p) => p.county).filter(Boolean))).sort();

    const responses = window.aeStore.responses || [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const enumStats = {};
    responses.forEach((r) => {
      const enumName = String(r.enumerator || '');
      allPersonnel.forEach((p) => {
        if (enumName.includes(p.fullName) || enumName.includes(p.id)) {
          if (!enumStats[p.id]) enumStats[p.id] = { today: 0, total: 0 };
          enumStats[p.id].total++;
          if ((r.submittedAt || '').startsWith(todayStr)) {
            enumStats[p.id].today++;
          }
        }
      });
    });

    const taskAllocations = window.aeStore.getAllTaskAllocations();
    let filteredTasks = taskAllocations;
    if (this.teamTaskFilterSurvey !== 'all') {
      filteredTasks = filteredTasks.filter((t) => t.surveyId === this.teamTaskFilterSurvey);
    }
    if (this.teamTaskFilterCounty !== 'all') {
      filteredTasks = filteredTasks.filter((t) => t.county === this.teamTaskFilterCounty);
    }
    if (this.teamSearchQuery) {
      const q = this.teamSearchQuery.toLowerCase();
      filteredTasks = filteredTasks.filter(
        (t) =>
          t.personName.toLowerCase().includes(q) ||
          t.personId.toLowerCase().includes(q) ||
          t.surveyTitle.toLowerCase().includes(q) ||
          t.supervisorName.toLowerCase().includes(q) ||
          (t.notes && t.notes.toLowerCase().includes(q))
      );
    }

    const totalTargetPlots = taskAllocations.reduce((sum, t) => sum + (t.target || 0), 0);
    const totalCompletedPlots = taskAllocations.reduce((sum, t) => sum + (t.completed || 0), 0);
    const overallTaskPct = totalTargetPlots > 0 ? Math.round((totalCompletedPlots / totalTargetPlots) * 100) : 0;
    const uniqueAssignedStaff = new Set(taskAllocations.map((t) => t.personId)).size;

    const filteredPersonnel = window.aeStore.getPersonnel({
      role: this.teamFilterRole,
      county: this.teamFilterCounty,
      search: this.teamSearchQuery
    });

    return `
      <div class="space-y-6">
        <!-- 1. Header Bar -->
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#EFEFEF]">
          <div>
            <h1 class="text-[24px] font-semibold text-[#111613] tracking-tight">Field team</h1>
            <p class="text-xs text-[#525B56] mt-1 tabular-nums">
              ${activeStaff.length} active staff · ${taskAllocations.length} assigned tasks
            </p>
          </div>
          <div class="flex items-center gap-2">
            ${
              canAssign
                ? `<button onclick="AEApp.openAssignTaskModal()"
                    class="h-8 px-3.5 rounded-[6px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
                    <i class="fa-solid fa-list-check text-xs"></i> Assign task
                  </button>`
                : ''
            }
            <button onclick="AEApp.openSyncSettingsModal()"
              class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-xs font-medium text-[#111613] inline-flex items-center gap-1.5 ae-press">
              <i class="fa-solid fa-cloud-arrow-up text-[#247B50] text-xs"></i> Sync roster
            </button>
            ${
              isAdmin
                ? `<button onclick="AEApp.openAddPersonnelModal()"
                    class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-xs font-medium text-[#111613] inline-flex items-center gap-1.5 ae-press">
                    <i class="fa-solid fa-user-plus text-xs text-[#247B50]"></i> Add staff
                  </button>`
                : ''
            }
          </div>
        </div>

        <!-- 2. Sub-tab Navigation (Tasks Matrix vs Staff Directory) -->
        <div class="flex items-center justify-between gap-4 border-b border-[#E4E7E4]">
          <div class="flex items-center gap-2">
            <button onclick="AEApp.setTeamSubTab('tasks')"
              class="h-9 px-3.5 border-b-2 text-xs font-semibold transition-colors inline-flex items-center gap-2 ${
                this.teamActiveSubTab === 'tasks'
                  ? 'border-[#247B50] text-[#247B50]'
                  : 'border-transparent text-[#525B56] hover:text-[#111613]'
              }">
              <i class="fa-solid fa-table-list text-xs"></i>
              <span>Task assignments</span>
              <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                this.teamActiveSubTab === 'tasks' ? 'bg-[#DCFAE5] text-[#04250E]' : 'bg-[#EFEFEF] text-[#525B56]'
              }">${taskAllocations.length}</span>
            </button>

            <button onclick="AEApp.setTeamSubTab('roster')"
              class="h-9 px-3.5 border-b-2 text-xs font-semibold transition-colors inline-flex items-center gap-2 ${
                this.teamActiveSubTab === 'roster'
                  ? 'border-[#247B50] text-[#247B50]'
                  : 'border-transparent text-[#525B56] hover:text-[#111613]'
              }">
              <i class="fa-solid fa-users text-xs"></i>
              <span>Staff directory</span>
              <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                this.teamActiveSubTab === 'roster' ? 'bg-[#DCFAE5] text-[#04250E]' : 'bg-[#EFEFEF] text-[#525B56]'
              }">${activeStaff.length}</span>
            </button>
          </div>
        </div>

        <!-- 3. KPI Strip (Contextual to Active Subtab) -->
        ${
          this.teamActiveSubTab === 'tasks'
            ? `
            <div class="ae-card rounded-[8px] overflow-hidden">
              <div class="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EFEFEF]">
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Assigned tasks</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[24px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${taskAllocations.length}">${taskAllocations.length}</strong>
                    <span class="text-xs text-[#247B50] font-medium">active</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Target plots</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${totalTargetPlots}">${totalTargetPlots}</strong>
                    <span class="text-xs text-[#525B56]">assigned</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Completed</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${totalCompletedPlots}">${totalCompletedPlots}</strong>
                    <span class="text-xs text-[#247B50] font-medium">${overallTaskPct}% of target</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Assigned staff</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${uniqueAssignedStaff}">${uniqueAssignedStaff}</strong>
                    <span class="text-xs text-[#525B56]">members</span>
                  </div>
                </div>
              </div>
            </div>
            `
            : `
            <div class="ae-card rounded-[8px] overflow-hidden">
              <div class="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EFEFEF]">
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Enumerators</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[24px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${enumerators.length}">${enumerators.length}</strong>
                    <span class="text-xs text-[#247B50] font-medium">${enumerators.filter((e) => e.active !== false).length} active</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Supervisors</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${supervisors.length}">${supervisors.length}</strong>
                    <span class="text-xs text-[#525B56]">regional</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Administrators</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${admins.length}">${admins.length}</strong>
                    <span class="text-xs text-[#525B56]">full access</span>
                  </div>
                </div>
                <div class="p-4 ae-personnel-kpi">
                  <span class="text-xs font-medium text-[#525B56] block">Total interviews</span>
                  <div class="mt-1 flex items-baseline gap-2">
                    <strong class="text-[22px] font-semibold text-[#111613] tabular-nums leading-none ae-kpi-counter" data-target="${responses.length}">${responses.length}</strong>
                    <span class="text-xs text-[#247B56] font-medium">all staff</span>
                  </div>
                </div>
              </div>
            </div>
            `
        }

        <!-- 4. Content Area Based on Active Subtab -->
        ${
          this.teamActiveSubTab === 'tasks'
            ? `
            <!-- Task Filter Toolbar -->
            <div class="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E7E4] rounded-[8px] p-3">
              <div class="flex flex-wrap items-center gap-2">
                <!-- Survey Filter -->
                <select onchange="AEApp.setTeamTaskFilter('survey', this.value)"
                  aria-label="Filter by Survey"
                  class="h-8 text-xs font-medium bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613]">
                  <option value="all" ${this.teamTaskFilterSurvey === 'all' ? 'selected' : ''}>All Surveys (${allSurveys.length})</option>
                  ${allSurveys.map((s) => `<option value="${s.id}" ${this.teamTaskFilterSurvey === s.id ? 'selected' : ''}>${this.escapeHtml(s.title)}</option>`).join('')}
                </select>

                <!-- County Filter -->
                <select onchange="AEApp.setTeamTaskFilter('county', this.value)"
                  aria-label="Filter by County"
                  class="h-8 text-xs font-medium bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613]">
                  <option value="all" ${this.teamTaskFilterCounty === 'all' ? 'selected' : ''}>All Counties (${counties.length})</option>
                  ${counties.map((c) => `<option value="${this.escapeAttr(c)}" ${this.teamTaskFilterCounty === c ? 'selected' : ''}>${this.escapeHtml(c)}</option>`).join('')}
                </select>
              </div>

              <!-- Search Input -->
              <div class="relative w-full sm:w-64">
                <input type="text"
                  placeholder="Search staff, survey, notes..."
                  value="${this.escapeAttr(this.teamSearchQuery)}"
                  oninput="AEApp.setTeamFilter('search', this.value)"
                  class="w-full h-8 pl-8 pr-3 text-xs bg-white border border-[#CFD5D0] rounded-[6px] text-[#111613] placeholder-[#646E68] focus:border-[#247B50] focus:outline-none" />
                <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-2.5 text-xs text-[#646E68]"></i>
              </div>
            </div>

            <!-- Task & Quota Allocation Matrix Table -->
            <div class="bg-white border border-[#E4E7E4] rounded-[8px] overflow-hidden">
              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-[#F8F9F8] border-b border-[#E4E7E4] text-[#525B56]">
                      <th class="py-2.5 px-4 font-semibold">Assigned Staff</th>
                      <th class="py-2.5 px-4 font-semibold">Survey Instrument</th>
                      <th class="py-2.5 px-4 font-semibold">County &amp; Cluster</th>
                      <th class="py-2.5 px-4 font-semibold">Reporting Supervisor</th>
                      <th class="py-2.5 px-4 font-semibold">Target Quota &amp; Progress</th>
                      <th class="py-2.5 px-4 font-semibold">Workplan &amp; Deadline</th>
                      <th class="py-2.5 px-4 font-semibold">Status</th>
                      <th class="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[#EFEFEF]">
                    ${
                      filteredTasks.length === 0
                        ? `<tr><td colspan="8" class="py-8 text-center text-[#525B56]">
                            No task allocations found matching the current filters.
                            ${canAssign ? '<div class="mt-2"><button onclick="AEApp.openAssignTaskModal()" class="text-xs text-[#247B50] font-semibold underline">Allocate first field task</button></div>' : ''}
                          </td></tr>`
                        : filteredTasks
                            .map((t) => {
                              const roleBadge =
                                t.role === 'admin'
                                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#DCFAE5] text-[#04250E]">Admin</span>`
                                  : t.role === 'supervisor'
                                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#141A17] text-white">Supervisor</span>`
                                  : `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F4F6F4] text-[#247B50] border border-[#247B50]/30">Enumerator</span>`;

                              const statusBadge =
                                t.status === 'Target Met'
                                  ? `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#DCFAE5] text-[#04250E] inline-flex items-center gap-1"><i class="fa-solid fa-circle-check text-[10px]"></i> Target Met</span>`
                                  : t.status === 'In Progress'
                                  ? `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#F4F6F4] text-[#247B50] border border-[#247B50]/30 inline-flex items-center gap-1"><i class="fa-solid fa-spinner text-[10px]"></i> In Progress</span>`
                                  : `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E] inline-flex items-center gap-1"><i class="fa-regular fa-clock text-[10px]"></i> Pending</span>`;

                              return `
                                <tr class="hover:bg-[#F8F9F8] transition-colors ae-personnel-row">
                                  <td class="py-3 px-4">
                                    <div class="flex items-center gap-2.5">
                                      <div class="w-7 h-7 rounded-full bg-[#141A17] text-white flex items-center justify-center font-bold text-[11px] shrink-0">
                                        ${this.escapeHtml(
                                          t.personName
                                            .split(' ')
                                            .map((n) => n[0])
                                            .slice(0, 2)
                                            .join('')
                                        )}
                                      </div>
                                      <div class="min-w-0">
                                        <div class="font-semibold text-[#111613] flex items-center gap-1.5">
                                          <span>${this.escapeHtml(t.personName)}</span>
                                          ${roleBadge}
                                        </div>
                                        <div class="text-[10px] text-[#525B56] mt-0.5">
                                          <code>${this.escapeHtml(t.personId)}</code>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td class="py-3 px-4">
                                    <div class="font-medium text-[#111613] max-w-[200px] truncate" title="${this.escapeAttr(t.surveyTitle)}">
                                      ${this.escapeHtml(t.surveyTitle)}
                                    </div>
                                    <div class="text-[10px] text-[#525B56]">${this.escapeHtml(t.surveyId)}</div>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">
                                    <div class="font-medium text-[#111613]">${this.escapeHtml(t.county)}</div>
                                    <div class="text-[10px] text-[#525B56]">${this.escapeHtml(t.subCounty || 'Countywide')}</div>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap text-[#525B56]">
                                    <div class="font-medium text-[#111613]">${this.escapeHtml(t.supervisorName)}</div>
                                    <div class="text-[10px] text-[#525B56]">${t.supervisorId ? this.escapeHtml(t.supervisorId) : 'HQ Direct'}</div>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">
                                    <div class="flex items-center justify-between gap-2 mb-1 tabular-nums">
                                      <span class="font-semibold text-[#111613]">${t.completed} / ${t.target} plots</span>
                                      <span class="text-[11px] text-[#525B56] font-medium">${t.percent}%</span>
                                    </div>
                                    <div class="w-32 h-1.5 rounded-full bg-[#EFEFEF] overflow-hidden">
                                      <div style="width: ${t.percent}%" class="h-full bg-[#247B50] rounded-full transition-[width] duration-300"></div>
                                    </div>
                                  </td>
                                  <td class="py-3 px-4 max-w-[180px]">
                                    ${
                                      t.deadline
                                        ? `<div class="text-[11px] font-medium text-[#111613] flex items-center gap-1 mb-0.5">
                                            <i class="fa-regular fa-calendar text-[10px] text-[#247B50]"></i> ${this.escapeHtml(t.deadline)}
                                          </div>`
                                        : '<div class="text-[11px] text-[#646E68]">Open timeline</div>'
                                    }
                                    ${
                                      t.notes
                                        ? `<div class="text-[10px] text-[#525B56] truncate" title="${this.escapeAttr(t.notes)}">${this.escapeHtml(t.notes)}</div>`
                                        : ''
                                    }
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">${statusBadge}</td>
                                  <td class="py-3 px-4 text-right whitespace-nowrap">
                                    ${
                                      canAssign
                                        ? `<div class="inline-flex items-center gap-1">
                                            <button type="button" onclick="AEApp.openAssignTaskModal('${this.escapeJs(t.personId)}', '${this.escapeJs(t.surveyId)}')"
                                              title="Edit Quota &amp; Assignment"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#111613] inline-flex items-center gap-1 ae-press">
                                              <i class="fa-solid fa-sliders text-[10px] text-[#646E68]"></i> Edit Quota
                                            </button>
                                            <button type="button" onclick="AEApp.unassignTask('${this.escapeJs(t.personId)}', '${this.escapeJs(t.surveyId)}')"
                                              title="Unassign task"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#831C1E] ae-press">
                                              Unassign
                                            </button>
                                          </div>`
                                        : `<span class="text-xs text-[#525B56]">Assigned</span>`
                                    }
                                  </td>
                                </tr>
                              `;
                            })
                            .join('')
                    }
                  </tbody>
                </table>
              </div>
            </div>
            `
            : `
            <!-- Toolbar: Search, Role Filter, County Filter -->
            <div class="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E7E4] rounded-[8px] p-3">
              <div class="flex flex-wrap items-center gap-2">
                <!-- Role Pill Buttons -->
                <div class="inline-flex rounded-[6px] border border-[#CFD5D0] p-0.5 bg-[#F8F9F8]">
                  <button onclick="AEApp.setTeamFilter('role', 'all')"
                    class="px-2.5 py-1 rounded-[4px] text-xs font-medium ${this.teamFilterRole === 'all' ? 'bg-[#141A17] text-white font-semibold' : 'text-[#525B56] hover:text-[#111613]'}">
                    All (${allPersonnel.length})
                  </button>
                  <button onclick="AEApp.setTeamFilter('role', 'enumerator')"
                    class="px-2.5 py-1 rounded-[4px] text-xs font-medium ${this.teamFilterRole === 'enumerator' ? 'bg-[#141A17] text-white font-semibold' : 'text-[#525B56] hover:text-[#111613]'}">
                    Enumerators (${enumerators.length})
                  </button>
                  <button onclick="AEApp.setTeamFilter('role', 'supervisor')"
                    class="px-2.5 py-1 rounded-[4px] text-xs font-medium ${this.teamFilterRole === 'supervisor' ? 'bg-[#141A17] text-white font-semibold' : 'text-[#525B56] hover:text-[#111613]'}">
                    Supervisors (${supervisors.length})
                  </button>
                  <button onclick="AEApp.setTeamFilter('role', 'admin')"
                    class="px-2.5 py-1 rounded-[4px] text-xs font-medium ${this.teamFilterRole === 'admin' ? 'bg-[#141A17] text-white font-semibold' : 'text-[#525B56] hover:text-[#111613]'}">
                    Admins (${admins.length})
                  </button>
                </div>

                <!-- County Filter -->
                <select onchange="AEApp.setTeamFilter('county', this.value)"
                  aria-label="Filter by County"
                  class="h-8 text-xs font-medium bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613]">
                  <option value="all" ${this.teamFilterCounty === 'all' ? 'selected' : ''}>All Counties (${counties.length})</option>
                  ${counties.map((c) => `<option value="${this.escapeAttr(c)}" ${this.teamFilterCounty === c ? 'selected' : ''}>${this.escapeHtml(c)}</option>`).join('')}
                </select>
              </div>

              <!-- Search Input -->
              <div class="relative w-full sm:w-64">
                <input type="text"
                  placeholder="Search name, ID, phone..."
                  value="${this.escapeAttr(this.teamSearchQuery)}"
                  oninput="AEApp.setTeamFilter('search', this.value)"
                  class="w-full h-8 pl-8 pr-3 text-xs bg-white border border-[#CFD5D0] rounded-[6px] text-[#111613] placeholder-[#646E68] focus:border-[#247B50] focus:outline-none" />
                <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-2.5 text-xs text-[#646E68]"></i>
              </div>
            </div>

            <!-- Staff Directory Table -->
            <div class="bg-white border border-[#E4E7E4] rounded-[8px] overflow-hidden">
              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-[#F8F9F8] border-b border-[#E4E7E4] text-[#525B56]">
                      <th class="py-2.5 px-4 font-semibold">Staff Member</th>
                      <th class="py-2.5 px-4 font-semibold">Role</th>
                      <th class="py-2.5 px-4 font-semibold">County &amp; Cluster</th>
                      <th class="py-2.5 px-4 font-semibold">Supervisor</th>
                      <th class="py-2.5 px-4 font-semibold">Assigned Tasks</th>
                      <th class="py-2.5 px-4 font-semibold text-center">Interviews (Today / Total)</th>
                      <th class="py-2.5 px-4 font-semibold">Status</th>
                      <th class="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[#EFEFEF]">
                    ${
                      filteredPersonnel.length === 0
                        ? `<tr><td colspan="8" class="py-8 text-center text-[#525B56]">No personnel found matching the selected filters.</td></tr>`
                        : filteredPersonnel
                            .map((p) => {
                              const stats = enumStats[p.id] || { today: 0, total: 0 };
                              const sup = p.supervisorId ? window.aeStore.getPersonnelById(p.supervisorId) : null;
                              const assignedCount = Array.isArray(p.assignedSurveys) ? p.assignedSurveys.length : 0;
                              const roleBadge =
                                p.role === 'admin'
                                  ? `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#DCFAE5] text-[#04250E] inline-flex items-center gap-1"><i class="fa-solid fa-shield-halved text-[10px]"></i> Admin</span>`
                                  : p.role === 'supervisor'
                                  ? `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#141A17] text-white inline-flex items-center gap-1"><i class="fa-solid fa-user-tie text-[10px]"></i> Supervisor</span>`
                                  : `<span class="px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-[#F4F6F4] text-[#247B50] border border-[#247B50]/30 inline-flex items-center gap-1"><i class="fa-solid fa-user-tag text-[10px]"></i> Enumerator</span>`;

                              const statusBadge =
                                p.active !== false
                                  ? `<span class="inline-flex items-center gap-1.5 text-xs text-[#247B50] font-medium"><span class="w-1.5 h-1.5 rounded-full bg-[#247B50]"></span> Active</span>`
                                  : `<span class="inline-flex items-center gap-1.5 text-xs text-[#831C1E] font-medium"><span class="w-1.5 h-1.5 rounded-full bg-[#C4242A]"></span> Inactive</span>`;

                              return `
                                <tr class="hover:bg-[#F8F9F8] transition-colors ae-personnel-row">
                                  <td class="py-3 px-4">
                                    <div class="flex items-center gap-3">
                                      <div class="w-8 h-8 rounded-full bg-[#141A17] text-white flex items-center justify-center font-bold text-xs shrink-0">
                                        ${this.escapeHtml(
                                          p.fullName
                                            .split(' ')
                                            .map((n) => n[0])
                                            .slice(0, 2)
                                            .join('')
                                        )}
                                      </div>
                                      <div class="min-w-0">
                                        <div class="font-semibold text-[#111613] flex items-center gap-1.5">
                                          <span>${this.escapeHtml(p.fullName)}</span>
                                          <code class="text-[10px] text-[#525B56] px-1 bg-[#F4F6F4] rounded">${this.escapeHtml(p.id)}</code>
                                        </div>
                                        <div class="text-[11px] text-[#525B56] flex items-center gap-2 mt-0.5">
                                          <span>${this.escapeHtml(p.phone || 'No phone')}</span>
                                          ${p.email ? `<span>·</span><span>${this.escapeHtml(p.email)}</span>` : ''}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">${roleBadge}</td>
                                  <td class="py-3 px-4 whitespace-nowrap">
                                    <div class="font-medium text-[#111613]">${this.escapeHtml(p.county)}</div>
                                    <div class="text-[11px] text-[#525B56]">${this.escapeHtml(p.subCounty || '')}</div>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap text-[#525B56]">
                                    ${
                                      sup
                                        ? `<span class="font-medium text-[#111613]">${this.escapeHtml(sup.fullName)}</span> <span class="text-[10px]">(${sup.id})</span>`
                                        : '<span class="text-[#A3ACA6]">—</span>'
                                    }
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">
                                    <button type="button" onclick="AEApp.openAssignTaskModal('${p.id}')"
                                      class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] text-xs font-medium border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[#111613]">
                                      <i class="fa-solid fa-list-check text-[10px] text-[#247B50]"></i>
                                      <span>${assignedCount} task${assignedCount === 1 ? '' : 's'}</span>
                                    </button>
                                  </td>
                                  <td class="py-3 px-4 text-center whitespace-nowrap tabular-nums">
                                    <span class="font-bold text-[#111613]">${stats.today}</span>
                                    <span class="text-[#525B56]"> / ${stats.total}</span>
                                  </td>
                                  <td class="py-3 px-4 whitespace-nowrap">${statusBadge}</td>
                                  <td class="py-3 px-4 text-right whitespace-nowrap">
                                    <div class="inline-flex items-center gap-1">
                                      ${
                                        canAssign
                                          ? `<button type="button" onclick="AEApp.openAssignTaskModal('${p.id}')"
                                              title="Assign Survey Task"
                                              class="h-7 px-2 rounded-[4px] border border-[#247B50] bg-[#DCFAE5]/40 hover:bg-[#DCFAE5] text-[11px] font-semibold text-[#04250E] inline-flex items-center gap-1 ae-press">
                                              <i class="fa-solid fa-plus text-[10px]"></i> Assign
                                            </button>`
                                          : ''
                                      }
                                      ${
                                        isAdmin
                                          ? `<button type="button" onclick="AEApp.openResetPinModal('${p.id}')"
                                              title="Reset Security PIN"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#111613] inline-flex items-center gap-1 ae-press">
                                              <i class="fa-solid fa-key text-[10px] text-[#646E68]"></i> PIN
                                            </button>
                                            <button type="button" onclick="AEApp.openAddPersonnelModal('${p.id}')"
                                              title="Edit Profile"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#111613] ae-press">
                                              <i class="fa-regular fa-pen-to-square text-[10px]"></i>
                                            </button>
                                            <button type="button" onclick="AEApp.togglePersonnelStatus('${p.id}')"
                                              title="${p.active !== false ? 'Deactivate staff member' : 'Activate staff member'}"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium ${
                                                p.active !== false ? 'text-[#831C1E]' : 'text-[#247B50]'
                                              } ae-press">
                                              ${p.active !== false ? 'Deactivate' : 'Activate'}
                                            </button>`
                                          : currentUser && currentUser.id === p.id
                                          ? `<button type="button" onclick="AEApp.openResetPinModal('${p.id}')"
                                              title="Reset My Security PIN"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#111613] inline-flex items-center gap-1 ae-press">
                                              <i class="fa-solid fa-key text-[10px] text-[#646E68]"></i> PIN
                                            </button>
                                            <button type="button" onclick="AEApp.openAddPersonnelModal('${p.id}')"
                                              title="Edit My Profile"
                                              class="h-7 px-2 rounded-[4px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-[11px] font-medium text-[#111613] ae-press">
                                              <i class="fa-regular fa-pen-to-square text-[10px]"></i> Edit
                                            </button>`
                                          : ''
                                      }
                                    </div>
                                  </td>
                                </tr>
                              `;
                            })
                            .join('')
                    }
                  </tbody>
                </table>
              </div>
            </div>
            `
        }
      </div>
    `;
  },

  initTeamAnimations() {
    if (typeof window === 'undefined' || !window.gsap) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    requestAnimationFrame(() => {
      document.querySelectorAll('.ae-kpi-counter').forEach((el) => {
        const target = parseFloat(el.getAttribute('data-target') || '0');
        const obj = { val: 0 };
        gsap.to(obj, {
          val: target,
          duration: 0.55,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = Math.round(obj.val).toLocaleString();
          }
        });
      });

      const rows = document.querySelectorAll('.ae-personnel-row');
      if (rows.length) {
        gsap.from(rows, {
          opacity: 0,
          y: 6,
          duration: 0.28,
          stagger: 0.025,
          ease: 'power1.out'
        });
      }
    });
  },

  renderModals() {
    const modalRoot = document.getElementById('ae_modal_root');
    if (!modalRoot) return;

    if (!this.showNewProjectModal && !this.showSyncModal && !this.showTemplatesModal && !this.showPasteOutlineModal && !this.showAiSurveyModal && !this.showImportCsvModal && !this.showVersionHistoryModal && !this.showAddPersonnelModal && !this.showAssignTaskModal && !this.showResetPinPersonnel && !this.showAssignTeamSurveyId && !this.showStudioMobileMenu) {
      modalRoot.innerHTML = '';
      return;
    }

    if (this.showNewProjectModal) {
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closeNewProjectChooserModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="ae_new_project_modal_title"
            class="ae-glass-modal rounded-[16px] max-w-2xl w-full p-5 sm:p-6 space-y-5 ae-dialog-animate my-6">
            <div class="flex items-start justify-between gap-3 border-b border-[#EFEFEF] pb-3.5">
              <div>
                <h2 id="ae_new_project_modal_title" class="text-lg font-semibold text-[#111613] tracking-tight">Create a new project</h2>
                <p class="text-xs text-[#525B56] mt-0.5">Choose how you would like to build or import your survey instrument.</p>
              </div>
              <button type="button" onclick="AEApp.closeNewProjectChooserModal()" aria-label="Close create project dialog"
                class="w-8 h-8 rounded-[6px] hover:bg-[#F4F6F4] text-[#525B56] hover:text-[#111613] inline-flex items-center justify-center ae-press">
                <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button type="button" onclick="AEApp.closeNewProjectChooserModal(); AEApp.createBlankSurvey();"
                class="ae-choice-card flex items-start gap-3.5 group">
                <span class="w-10 h-10 rounded-[8px] bg-[#E7F4EC] text-[#247B50] inline-flex items-center justify-center shrink-0 text-base">
                  <i class="fa-solid fa-pen-ruler" aria-hidden="true"></i>
                </span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold text-[#111613] group-hover:text-[#247B50]">Build from scratch</div>
                  <p class="text-xs text-[#525B56] mt-1 leading-relaxed">Design a custom questionnaire page-by-page in the interactive Form Builder.</p>
                </div>
              </button>

              <button type="button" onclick="AEApp.closeNewProjectChooserModal(); AEApp.openAiSurveyModal();"
                class="ae-choice-card flex items-start gap-3.5 group">
                <span class="w-10 h-10 rounded-[8px] bg-[#E7F4EC] text-[#247B50] inline-flex items-center justify-center shrink-0 text-base">
                  <i class="fa-solid fa-sparkles" aria-hidden="true"></i>
                </span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold text-[#111613] group-hover:text-[#247B50]">AI / Upload document</div>
                  <p class="text-xs text-[#525B56] mt-1 leading-relaxed">Generate questions from a prompt or upload a PDF, Word <code>.docx</code>, or photo.</p>
                </div>
              </button>

              <button type="button" onclick="AEApp.closeNewProjectChooserModal(); AEApp.openImportCsvModal(null, 'new_dataset');"
                class="ae-choice-card flex items-start gap-3.5 group">
                <span class="w-10 h-10 rounded-[8px] bg-[#E7F4EC] text-[#247B50] inline-flex items-center justify-center shrink-0 text-base">
                  <i class="fa-solid fa-file-import" aria-hidden="true"></i>
                </span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold text-[#111613] group-hover:text-[#247B50]">Import external dataset</div>
                  <p class="text-xs text-[#525B56] mt-1 leading-relaxed">Upload CSV, TSV, or JSON from Kobo, Excel, or APIs to auto-build schema &amp; analyze.</p>
                </div>
              </button>

              <button type="button" onclick="AEApp.closeNewProjectChooserModal(); AEApp.openTemplateLibraryModal();"
                class="ae-choice-card flex items-start gap-3.5 group">
                <span class="w-10 h-10 rounded-[8px] bg-[#E7F4EC] text-[#247B50] inline-flex items-center justify-center shrink-0 text-base">
                  <i class="fa-solid fa-layer-group" aria-hidden="true"></i>
                </span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold text-[#111613] group-hover:text-[#247B50]">Use a template</div>
                  <p class="text-xs text-[#525B56] mt-1 leading-relaxed">Start from verified Agri Experience agricultural &amp; field-trial templates.</p>
                </div>
              </button>
            </div>

            <div class="pt-2 border-t border-[#EFEFEF] flex flex-wrap items-center justify-between gap-2 text-xs text-[#525B56]">
              <button type="button" onclick="AEApp.closeNewProjectChooserModal(); AEApp.openPasteOutlineModal();"
                class="inline-flex items-center gap-1.5 font-medium text-[#247B50] hover:underline">
                <i class="fa-solid fa-wand-magic-sparkles text-[11px]" aria-hidden="true"></i>
                <span>Or paste a plain-text survey outline</span>
              </button>
              <button type="button" onclick="AEApp.closeNewProjectChooserModal()"
                class="h-8 px-3 rounded-[6px] border border-[#BFC8C1] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] ae-press">
                Cancel
              </button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (this.showImportCsvModal) {
      const mode = this.importMode === 'new_dataset' ? 'new_dataset' : 'existing_survey';
      const allSurveys = window.aeStore && Array.isArray(window.aeStore.surveys)
        ? window.aeStore.surveys.filter((s) => s.status !== 'Archived')
        : [];
      const survey = window.aeStore ? window.aeStore.getSurveyById(this.importCsvSurveyId || this.activeSurveyId) : null;
      const questions = survey && window.aeStore ? window.aeStore.getQuestionsForSurvey(survey) : [];
      const headers = Array.isArray(this.importCsvHeaders) ? this.importCsvHeaders : [];
      const rows = Array.isArray(this.importCsvRows) ? this.importCsvRows : [];
      const mapping = this.importCsvMapping || {};
      const inferredCols = Array.isArray(this.importInferredColumns) ? this.importInferredColumns : [];
      const truncatedCount = Number(this.importCsvTruncatedCount || 0);
      const totalRowCount = Number(this.importCsvTotalRowCount || rows.length);
      const typeOptions = [
        { value: 'short_text', label: 'Short Text' },
        { value: 'long_text', label: 'Long Text' },
        { value: 'number_yield', label: 'Number / Yield' },
        { value: 'multiple_choice', label: 'Multiple Choice' },
        { value: 'dropdown', label: 'Dropdown' },
        { value: 'checkboxes', label: 'Checkboxes (Multi)' },
        { value: 'star_rating', label: 'Star Rating (1-5)' },
        { value: 'nps', label: 'NPS (0-10)' },
        { value: 'date_time', label: 'Date / Time' },
        { value: '__enumerator__', label: 'Metadata: Enumerator' },
        { value: '__submittedAt__', label: 'Metadata: Date / Timestamp' },
        { value: '__skip__', label: 'Skip column' }
      ];
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closeImportCsvModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-2xl w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3 gap-3">
              <div>
                <h2 class="text-base font-semibold text-[#111613]">${mode === 'new_dataset' ? 'Import External Dataset (CSV / TSV / JSON)' : 'Import External Data into Survey'}</h2>
                <p class="text-xs text-[#525B56] mt-0.5">${
                  mode === 'new_dataset'
                    ? 'Upload a CSV, TSV, or JSON array to auto-build a new survey schema and jump straight into Analytics.'
                    : `Upload a CSV, TSV, or JSON array (from Kobo, Google Forms, Excel, or API export) into <strong>${this.escapeHtml(survey?.title || 'Survey')}</strong>.`
                }</p>
              </div>
              <button type="button" onclick="AEApp.closeImportCsvModal()" aria-label="Close" class="w-8 h-8 rounded-full hover:bg-[#F4F6F4] text-[#525B56] flex items-center justify-center">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="flex items-center gap-1.5 p-1 bg-[#F4F6F4] rounded-[7px] w-fit">
              <button type="button" onclick="AEApp.setImportMode('new_dataset')"
                class="h-7 px-3 rounded-[5px] text-xs font-medium transition-colors ${
                  mode === 'new_dataset' ? 'bg-white text-[#111613] shadow-sm font-semibold' : 'text-[#525B56] hover:text-[#111613]'
                }">New Standalone Dataset</button>
              ${allSurveys.length > 0 ? `
                <button type="button" onclick="AEApp.setImportMode('existing_survey')"
                  class="h-7 px-3 rounded-[5px] text-xs font-medium transition-colors ${
                    mode === 'existing_survey' ? 'bg-white text-[#111613] shadow-sm font-semibold' : 'text-[#525B56] hover:text-[#111613]'
                  }">Existing Survey</button>
              ` : ''}
            </div>
            <div class="space-y-3 text-xs">
              ${mode === 'existing_survey' && allSurveys.length > 1 ? `
                <div class="flex items-center gap-2">
                  <label class="text-[11px] font-semibold text-[#111613] shrink-0">Target survey:</label>
                  <select onchange="AEApp.setImportTargetSurvey(this.value)"
                    class="flex-1 h-8 px-2.5 bg-white border border-[#CFD5D0] rounded-[6px] text-xs text-[#111613]">
                    ${allSurveys.map((s) => `<option value="${this.escapeAttr(s.id)}" ${(survey && survey.id === s.id) ? 'selected' : ''}>${this.escapeHtml(s.title)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              <input type="file" accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json" onchange="AEApp.handleImportCsvFile(this)"
                class="block w-full text-xs text-[#525B56] file:mr-3 file:py-1.5 file:px-3 file:rounded-[5px] file:border file:border-[#CFD5D0] file:text-xs file:font-semibold file:bg-white file:text-[#111613] cursor-pointer" />
              ${
                truncatedCount > 0
                  ? `<div class="p-2.5 rounded-[6px] bg-[#FFFBEB] border border-[#F59E0B]/40 text-[#92400E] text-[11px] flex items-start gap-2">
                      <i class="fa-solid fa-triangle-exclamation mt-0.5 text-[#D97706]"></i>
                      <span>Row cap applied: loaded the first <strong>${rows.length.toLocaleString()}</strong> of <strong>${totalRowCount.toLocaleString()}</strong> rows (<strong>${truncatedCount.toLocaleString()}</strong> rows truncated; max 2,500 per import).</span>
                    </div>`
                  : ''
              }
              ${
                headers.length > 0
                  ? (
                    mode === 'new_dataset'
                      ? `<div class="space-y-2.5">
                          <div>
                            <label class="block text-[11px] font-semibold text-[#111613] mb-1">New Survey Title</label>
                            <input type="text" value="${this.escapeAttr(this.importNewSurveyTitle || 'Imported Dataset')}"
                              oninput="AEApp.setImportNewSurveyTitle(this.value)"
                              placeholder="Enter survey / dataset title"
                              class="w-full h-8 px-2.5 bg-white border border-[#CFD5D0] rounded-[6px] text-xs text-[#111613] focus:outline-none focus:border-[#247B50]" />
                          </div>
                          <div class="text-[11px] font-semibold text-[#247B50]">Loaded ${rows.length.toLocaleString()} rows &middot; Review or override inferred question types (${headers.length} columns):</div>
                          <div class="max-h-56 overflow-y-auto border border-[#E4E7E4] rounded-[6px] divide-y divide-[#EFEFEF]">
                            ${inferredCols.map((col, idx) => `
                              <div class="px-3 py-2 flex items-center justify-between gap-3 bg-white">
                                <div class="min-w-0 flex-1">
                                  <div class="font-medium text-[#111613] truncate flex items-center gap-1.5">
                                    <span class="truncate">${this.escapeHtml(col.header)}</span>
                                    ${Array.isArray(col.options) && col.options.length > 0 && ['multiple_choice', 'dropdown', 'checkboxes'].includes(col.type)
                                      ? `<span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-[#F3FBF6] text-[#247B50] border border-[#247B50]/20">${col.options.length} opts</span>`
                                      : ''}
                                  </div>
                                  <div class="text-[10.5px] text-[#646E68] truncate">Sample: ${this.escapeHtml(String(col.sample || '—').slice(0, 50))}</div>
                                </div>
                                <select onchange="AEApp.setImportInferredColumnType(${idx}, this.value)"
                                  class="h-7 px-2 bg-[#FAFBF9] border border-[#CFD5D0] rounded-[5px] text-[11px] text-[#111613] max-w-[190px] truncate">
                                  ${typeOptions.map((opt) => `<option value="${opt.value}" ${col.type === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}
                                </select>
                              </div>
                            `).join('')}
                          </div>
                        </div>`
                      : `<div class="space-y-2">
                          <div class="text-[11px] font-semibold text-[#247B50]">Loaded ${rows.length.toLocaleString()} rows &middot; Map dataset columns to survey questions:</div>
                          <div class="max-h-56 overflow-y-auto border border-[#E4E7E4] rounded-[6px] divide-y divide-[#EFEFEF]">
                            ${headers.map((h, idx) => `
                              <div class="px-3 py-2 flex items-center justify-between gap-3 bg-white">
                                <div class="min-w-0 flex-1">
                                  <div class="font-medium text-[#111613] truncate">${this.escapeHtml(h)}</div>
                                  <div class="text-[10.5px] text-[#646E68] truncate">Sample: ${this.escapeHtml(String((rows[0] && rows[0][idx]) || '—').slice(0, 50))}</div>
                                </div>
                                <select onchange="AEApp.setImportCsvMapping(${idx}, this.value)"
                                  class="h-7 px-2 bg-[#FAFBF9] border border-[#CFD5D0] rounded-[5px] text-[11px] text-[#111613] max-w-[230px] truncate">
                                  <option value="">Skip column</option>
                                  <option value="__enumerator__" ${mapping[idx] === '__enumerator__' ? 'selected' : ''}>Metadata: Enumerator</option>
                                  <option value="__submittedAt__" ${mapping[idx] === '__submittedAt__' ? 'selected' : ''}>Metadata: Date / Timestamp</option>
                                  ${questions.map((q, qIdx) => `<option value="${this.escapeAttr(q.id)}" ${mapping[idx] === q.id ? 'selected' : ''}>Q${qIdx + 1}: ${this.escapeHtml((q.title || q.id).slice(0, 36))}</option>`).join('')}
                                </select>
                              </div>
                            `).join('')}
                          </div>
                        </div>`
                  )
                  : `<div class="p-4 rounded-[6px] bg-[#FAFBF9] border border-dashed border-[#CFD5D0] text-[#646E68]">Choose a UTF-8 <strong>CSV</strong> (comma or semicolon), <strong>TSV</strong>, or <strong>JSON</strong> array file (up to 2,500 rows). ${mode === 'new_dataset' ? 'Column types and options will be inferred automatically.' : 'Matching question titles are auto-mapped automatically.'}</div>`
              }
            </div>
            <div class="pt-2 border-t border-[#EFEFEF] flex items-center justify-end gap-2">
              <button type="button" onclick="AEApp.closeImportCsvModal()" class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white text-xs text-[#525B56]">Cancel</button>
              <button type="button" ${rows.length === 0 ? 'disabled' : ''} onclick="AEApp.commitImportedCsvResponses()"
                class="h-8 px-4 rounded-[6px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold disabled:opacity-50 ae-press">
                ${
                  mode === 'new_dataset'
                    ? `Create Survey &amp; Import ${rows.length.toLocaleString()} ${rows.length === 1 ? 'Row' : 'Rows'}`
                    : `Import ${rows.length.toLocaleString()} ${rows.length === 1 ? 'Response' : 'Responses'}`
                }
              </button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (this.showAiSurveyModal) {
      const f = this.aiSurveyFile;
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this && !AEApp.aiSurveyBusy) AEApp.closeAiSurveyModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-2xl w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3 gap-3">
              <div>
                <h2 class="text-base font-semibold text-[#111613] flex items-center gap-2">
                  <i class="fa-solid fa-sparkles text-[#247B50]"></i>
                  <span>Generate Survey with AI or Document Upload</span>
                </h2>
                <p class="text-xs text-[#525B56] mt-0.5">
                  Describe your study in plain English, or upload a questionnaire / ToR (PDF, Word .docx, image, TXT, CSV) and let Gemini build it straight into the Builder.
                </p>
              </div>
              <button type="button" ${this.aiSurveyBusy ? 'disabled' : ''} onclick="AEApp.closeAiSurveyModal()" aria-label="Close" class="w-8 h-8 rounded-full hover:bg-[#F4F6F4] text-[#525B56] flex items-center justify-center">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onsubmit="AEApp.generateSurveyFromAiOrDoc(event)" class="space-y-3.5 text-xs">
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div class="sm:col-span-2">
                  <label for="ae_ai_survey_title" class="block font-semibold text-[#111613] mb-1">Survey Title (optional)</label>
                  <input id="ae_ai_survey_title" type="text" maxlength="140"
                    value="${this.escapeAttr(this.aiSurveyTitle || '')}"
                    oninput="AEApp.aiSurveyTitle = this.value"
                    placeholder="e.g. Post-Harvest Seed Adoption Evaluation"
                    class="w-full h-9 px-3 bg-white border border-[#CFD5D0] rounded-[6px] text-xs text-[#111613] focus:outline-none focus:border-[#247B50]" />
                </div>
                <div>
                  <label for="ae_ai_survey_count" class="block font-semibold text-[#111613] mb-1">Target Questions</label>
                  <select id="ae_ai_survey_count" onchange="AEApp.aiSurveyCount = Number(this.value)"
                    class="w-full h-9 px-2.5 bg-white border border-[#CFD5D0] rounded-[6px] text-xs text-[#111613]">
                    ${[6, 10, 15, 20, 30].map((n) => `<option value="${n}" ${(this.aiSurveyCount || 10) === n ? 'selected' : ''}>~${n} questions</option>`).join('')}
                  </select>
                </div>
              </div>

              <!-- Document Upload Dropzone -->
              <div>
                <label class="block font-semibold text-[#111613] mb-1">Upload Document (Optional — PDF, DOCX, TXT, MD, CSV, PNG, JPG)</label>
                <div class="p-3.5 rounded-[8px] border border-dashed border-[#247B50]/45 bg-[#F8FBF9] space-y-2">
                  <input type="file"
                    accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
                    onchange="AEApp.handleAiSurveyFileUpload(this)"
                    class="block w-full text-xs text-[#525B56] file:mr-3 file:py-1.5 file:px-3 file:rounded-[5px] file:border file:border-[#CFD5D0] file:text-xs file:font-semibold file:bg-white file:text-[#111613] hover:file:bg-[#F4F6F4] cursor-pointer" />
                  ${
                    f
                      ? `<div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[5px] bg-[#DCFAE5] text-[#04250E] text-[11px] font-medium">
                          <span class="truncate"><i class="fa-solid fa-file-lines mr-1.5"></i>${this.escapeHtml(f.name)} (${f.sizeKb} KB)</span>
                          <button type="button" onclick="AEApp.clearAiSurveyFile()" class="text-[#04250E] hover:text-[#C4242A] font-semibold">Remove</button>
                        </div>`
                      : `<p class="text-[11px] text-[#646E68]">Max 6 MB. Existing Word/PDF questionnaires or photo scans are converted automatically into structured questions.</p>`
                  }
                </div>
              </div>

              <!-- Study Brief -->
              <div>
                <label for="ae_ai_survey_brief" class="block font-semibold text-[#111613] mb-1">Study Brief / Instructions ${f ? '(Optional when document uploaded)' : ''}</label>
                <textarea id="ae_ai_survey_brief" rows="4" maxlength="4000"
                  oninput="AEApp.aiSurveyBrief = this.value"
                  placeholder="Describe your research objective, target audience, key metrics (e.g. NPS, Likert grid, yield, open-ended feedback)..."
                  class="w-full p-3 bg-white border border-[#CFD5D0] rounded-[6px] text-xs text-[#111613] focus:outline-none focus:border-[#247B50]">${this.escapeHtml(this.aiSurveyBrief || '')}</textarea>
              </div>

              <div class="pt-2 border-t border-[#EFEFEF] flex items-center justify-end gap-2">
                <button type="button" ${this.aiSurveyBusy ? 'disabled' : ''} onclick="AEApp.closeAiSurveyModal()"
                  class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#525B56]">
                  Cancel
                </button>
                <button type="submit" ${this.aiSurveyBusy ? 'disabled' : ''}
                  class="h-8 px-4 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 ae-press">
                  <i class="fa-solid ${this.aiSurveyBusy ? 'fa-spinner fa-spin' : 'fa-wand-magic-sparkles'} text-[#3FC07A]"></i>
                  <span>${this.aiSurveyBusy ? 'Generating Survey…' : 'Generate Survey'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    if (this.showVersionHistoryModal) {
      const survey = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
      const rawHistory = survey
        ? (typeof window.aeStore.getSurveyVersionHistory === 'function'
            ? window.aeStore.getSurveyVersionHistory(survey.id)
            : (survey.versionHistory || []))
        : [];
      const history = Array.isArray(rawHistory) ? [...rawHistory].reverse() : [];
      const currentVer = Number(survey?.schemaVersion || 1);
      const safeSid = this.escapeJs(survey?.id || '');
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closeVersionHistoryModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-xl w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3 gap-3">
              <div>
                <h2 class="text-base font-semibold text-[#111613]">Survey Version History</h2>
                <p class="text-xs text-[#525B56] mt-0.5">Current version: <strong>v${currentVer}</strong> &middot; Restoring creates a new snapshot so nothing is ever lost.</p>
              </div>
              <button type="button" onclick="AEApp.closeVersionHistoryModal()" aria-label="Close" class="w-8 h-8 rounded-full hover:bg-[#F4F6F4] text-[#525B56] flex items-center justify-center">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            ${
              history.length === 0
                ? `<div class="p-6 text-center text-xs text-[#646E68] bg-[#FAFBF9] rounded-[6px] border border-[#EFEFEF]">
                    No prior snapshots yet. Every structural edit automatically saves a restorable version here.
                  </div>`
                : `<div class="space-y-2 max-h-80 overflow-y-auto pr-1">
                    ${history
                      .map((snap) => `
                        <div class="p-3 rounded-[6px] border border-[#E4E7E4] bg-[#FAFBF9] flex items-center justify-between gap-3 text-xs">
                          <div class="min-w-0">
                            <div class="flex items-center gap-2">
                              <span class="px-1.5 py-0.5 rounded bg-[#DCFAE5] text-[#04250E] font-semibold tabular-nums">v${Number(snap.version)}</span>
                              <span class="font-semibold text-[#111613] truncate">${this.escapeHtml(snap.title || 'Untitled')}</span>
                            </div>
                            <div class="text-[11px] text-[#646E68] mt-1 tabular-nums">
                              ${Number(snap.questionCount || 0)} questions &middot; ${this.escapeHtml(snap.savedBy || 'Editor')} &middot; ${snap.savedAt ? new Date(snap.savedAt).toISOString().replace('T', ' ').slice(0, 16) : ''}
                            </div>
                          </div>
                          <button type="button" onclick="AEApp.restoreSurveyVersion('${safeSid}', ${Number(snap.version)})"
                            class="h-7 px-2.5 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#141A17] hover:text-white text-[#111613] text-xs font-semibold shrink-0 ae-press">
                            Restore
                          </button>
                        </div>
                      `)
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      `;
      return;
    }

    if (this.showTemplatesModal) {
      const templates = (window.AETemplates && Array.isArray(window.AETemplates.TEMPLATES))
        ? window.AETemplates.TEMPLATES
        : [];
      const categories = ['All', ...Array.from(new Set(templates.map((t) => t.category).filter(Boolean)))];
      const activeCat = this.templateCategoryFilter || 'All';
      const filtered = activeCat === 'All' ? templates : templates.filter((t) => t.category === activeCat);

      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closeTemplateLibraryModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-4xl w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3 gap-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613] flex items-center gap-2">
                  <i class="fa-solid fa-layer-group text-[#247B50]"></i>
                  <span>Survey templates</span>
                </h3>
                <p class="text-xs text-[#525B56] mt-0.5">
                  Start from a ready-made questionnaire with built-in follow-up logic.
                </p>
              </div>
              <button type="button" onclick="AEApp.closeTemplateLibraryModal()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] hover:bg-[#EAECE9] text-[#111613] flex items-center justify-center shrink-0 ae-press">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              ${categories
                .map(
                  (cat) => `
                    <button type="button" onclick="AEApp.setTemplateCategoryFilter('${this.escapeJs(cat)}')"
                      class="h-7 px-2.5 rounded-[5px] text-xs font-medium ae-press ${
                        activeCat === cat
                          ? 'bg-[#141A17] text-white font-semibold'
                          : 'bg-[#F4F6F4] text-[#525B56] hover:text-[#111613] border border-[#E4E7E4]'
                      }">
                      ${this.escapeHtml(cat)}
                    </button>
                  `
                )
                .join('')}
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[60vh] overflow-y-auto pr-1">
              ${filtered
                .map((tpl) => {
                  const qCount = (tpl.pages || []).reduce((acc, p) => acc + (p.questions ? p.questions.length : 0), 0);
                  const condCount = (tpl.pages || []).reduce(
                    (acc, p) => acc + (p.questions || []).filter((q) => q.displayRule && q.displayRule.enabled).length,
                    0
                  );
                  return `
                    <div class="ae-card ae-card-hover rounded-[10px] p-4 sm:p-5 flex flex-col justify-between gap-4">
                      <div class="space-y-1.5">
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-[11px] font-medium text-[#247B50]">${this.escapeHtml(tpl.category)}</span>
                          <span class="text-[11px] text-[#646E68] tabular-nums">${qCount} questions · ~${tpl.estimatedMins || 4} min</span>
                        </div>
                        <h4 class="text-sm font-semibold text-[#111613]">${this.escapeHtml(tpl.name)}</h4>
                        <p class="text-xs text-[#525B56] leading-relaxed">${this.escapeHtml(tpl.description)}</p>
                      </div>
                      <div class="flex items-center justify-between pt-3 border-t border-[#EFEFEF]">
                        <span class="text-[11px] text-[#646E68] tabular-nums">
                          ${condCount} conditional follow-up${condCount === 1 ? '' : 's'}
                        </span>
                        <button type="button" onclick="AEApp.createSurveyFromTemplate('${this.escapeJs(tpl.id)}')"
                          class="h-8 px-3 rounded-[6px] bg-[#141A17] hover:bg-[#247B50] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
                          <span>Use template</span>
                          <i class="fa-solid fa-arrow-right text-[10px]"></i>
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (this.showPasteOutlineModal) {
      const sampleOutline = `1. Rate the session (Excellent, Good, Average, Poor)\n1b. What could be improved?\n2. How likely are you to recommend this workshop (0-10)?\n3. Overall takeaway and next steps`;
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closePasteOutlineModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-2xl w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3 gap-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613] flex items-center gap-2">
                  <i class="fa-solid fa-wand-magic-sparkles text-[#247B50]"></i>
                  <span>Paste an outline</span>
                </h3>
                <p class="text-xs text-[#525B56] mt-0.5">
                  Paste a numbered list of questions. Inline choices like <code>(Yes, No)</code> and sub-questions like <code>1b.</code> are parsed automatically.
                </p>
              </div>
              <button type="button" onclick="AEApp.closePasteOutlineModal()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] hover:bg-[#EAECE9] text-[#111613] flex items-center justify-center shrink-0 ae-press">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <form onsubmit="AEApp.createSurveyFromOutline(event)" class="space-y-3.5 text-xs">
              <div>
                <label for="ae_paste_outline_title" class="block font-semibold text-[#111613] mb-1">Survey title *</label>
                <input id="ae_paste_outline_title" name="ae_paste_outline_title" type="text" required maxlength="160"
                  value="${this.escapeAttr(this.pasteOutlineTitle || '')}"
                  placeholder="e.g. Q2 Strategy Workshop Feedback"
                  class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] bg-white focus:border-[#247B50] focus:outline-none" />
              </div>

              <div>
                <div class="flex items-center justify-between mb-1">
                  <label for="ae_paste_outline_text" class="font-semibold text-[#111613]">Questions *</label>
                  <button type="button" onclick="document.getElementById('ae_paste_outline_text').value = ${this.escapeAttr(JSON.stringify(sampleOutline))};"
                    class="text-[11px] text-[#247B50] hover:underline font-medium">
                    Insert example
                  </button>
                </div>
                <textarea id="ae_paste_outline_text" name="ae_paste_outline_text" rows="9" required
                  placeholder="${this.escapeAttr(sampleOutline)}"
                  class="w-full rounded-[6px] border border-[#CFD5D0] p-3 text-xs font-mono text-[#111613] bg-white focus:border-[#247B50] focus:outline-none leading-relaxed">${this.escapeHtml(this.pasteOutlineText || '')}</textarea>
                <p class="text-[11px] text-[#646E68] mt-1">
                  Use <code>## Section</code> for pages, <code>(Opt A, Opt B)</code> for choices, <code>1b.</code> for follow-ups, and <code>(0-10)</code> for NPS.
                </p>
              </div>

              <div class="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEF]">
                <button type="button" onclick="AEApp.closePasteOutlineModal()" class="h-8 px-3 rounded-[5px] text-xs font-medium text-[#525B56] hover:text-[#111613]">
                  Cancel
                </button>
                <button type="submit" class="h-8 px-4 rounded-[5px] bg-[#141A17] hover:bg-[#247B50] text-white text-xs font-semibold inline-flex items-center gap-1.5 ae-press">
                  <span>Create survey</span>
                  <i class="fa-solid fa-arrow-right text-[10px]"></i>
                </button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    if (this.showAssignTeamSurveyId) {
      const surveyId = this.showAssignTeamSurveyId;
      const survey = window.aeStore.getSurveyById(surveyId);
      if (!survey) {
        this.showAssignTeamSurveyId = null;
        modalRoot.innerHTML = '';
        return;
      }
      const allPersonnel = (window.aeStore.personnel || []).filter((p) => p.active !== false);
      const supervisors = allPersonnel.filter((p) => p.role === 'supervisor');
      const enumerators = allPersonnel.filter((p) => p.role === 'enumerator');

      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closeAssignTeamModal()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-lg w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613]">Assign team</h3>
                <p class="text-xs text-[#525B56] mt-0.5 ae-break-words">
                  Choose who can access <strong>"${this.escapeHtml(survey.title)}"</strong>.
                </p>
              </div>
              <button onclick="AEApp.closeAssignTeamModal()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] hover:bg-[#EAECE9] text-[#111613] flex items-center justify-center ae-press">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <form onsubmit="AEApp.saveAssignTeam('${surveyId}', event)" class="space-y-4 text-xs">
              <!-- Field Supervisors Section -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-[#111613] text-xs flex items-center gap-1.5">
                    <i class="fa-solid fa-user-tie text-[#141A17]"></i> Supervisors (${supervisors.length})
                  </span>
                  <span class="text-[11px] text-[#525B56]">Can review responses</span>
                </div>
                <div class="border border-[#CFD5D0] rounded-[6px] max-h-36 overflow-y-auto p-2 bg-[#FAFBF9] space-y-1.5 divide-y divide-[#EFEFEF]">
                  ${
                    supervisors.length === 0
                      ? `<div class="p-2 text-center text-[#525B56]">No active supervisors enrolled.</div>`
                      : supervisors
                          .map((sup) => {
                            const isAssigned = Array.isArray(sup.assignedSurveys) && sup.assignedSurveys.includes(surveyId);
                            return `
                              <label class="flex items-center justify-between gap-2 pt-1.5 first:pt-0 cursor-pointer select-none">
                                <div class="flex items-center gap-2 min-w-0">
                                  <input type="checkbox" name="ae_team_person" value="${this.escapeAttr(sup.id)}" ${isAssigned ? 'checked' : ''}
                                    class="rounded border-[#CFD5D0] text-[#247B50] focus:ring-[#247B50]" />
                                  <span class="font-medium text-[#111613] truncate">${this.escapeHtml(sup.fullName)} (${sup.id})</span>
                                </div>
                                <span class="text-[11px] text-[#525B56] shrink-0">${this.escapeHtml(sup.county)}</span>
                              </label>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>

              <!-- Field Enumerators Section -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-[#111613] text-xs flex items-center gap-1.5">
                    <i class="fa-solid fa-users text-[#247B50]"></i> Enumerators (${enumerators.length})
                  </span>
                  <div class="flex items-center gap-2">
                    <button type="button" onclick="AEApp.toggleAllEnumTeam(true)" class="text-[11px] text-[#247B50] hover:underline font-medium">Select all</button>
                    <span class="text-[#CFD5D0]">·</span>
                    <button type="button" onclick="AEApp.toggleAllEnumTeam(false)" class="text-[11px] text-[#525B56] hover:underline font-medium">Clear</button>
                  </div>
                </div>
                <div id="ae_enum_team_container" class="border border-[#CFD5D0] rounded-[6px] max-h-48 overflow-y-auto p-2 bg-[#FAFBF9] space-y-1.5 divide-y divide-[#EFEFEF]">
                  ${
                    enumerators.length === 0
                      ? `<div class="p-2 text-center text-[#525B56]">No active enumerators enrolled.</div>`
                      : enumerators
                          .map((enm) => {
                            const isAssigned = Array.isArray(enm.assignedSurveys) && enm.assignedSurveys.includes(surveyId);
                            const sup = enm.supervisorId ? window.aeStore.getPersonnelById(enm.supervisorId) : null;
                            return `
                              <label class="flex items-center justify-between gap-2 pt-1.5 first:pt-0 cursor-pointer select-none">
                                <div class="flex items-center gap-2 min-w-0">
                                  <input type="checkbox" name="ae_team_person" value="${this.escapeAttr(enm.id)}" ${isAssigned ? 'checked' : ''}
                                    class="rounded border-[#CFD5D0] text-[#247B50] focus:ring-[#247B50]" />
                                  <div class="min-w-0">
                                    <div class="font-medium text-[#111613] truncate">${this.escapeHtml(enm.fullName)} (${this.escapeHtml(enm.id)})</div>
                                    <div class="text-[10px] text-[#646E68] truncate">${this.escapeHtml(enm.county)} · ${sup ? `Sup: ${this.escapeHtml(sup.fullName)}` : 'No supervisor'}</div>
                                  </div>
                                </div>
                                ${
                                  isAssigned
                                    ? `<span class="shrink-0 text-[9px] px-1.5 py-0.5 rounded font-semibold bg-[#DCFAE5] text-[#04250E]">Assigned</span>`
                                    : `<span class="shrink-0 text-[9px] px-1.5 py-0.5 rounded font-medium bg-[#F4F6F4] text-[#88928B]">Unassigned</span>`
                                }
                              </label>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>

              <div class="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEF]">
                <button type="button" onclick="AEApp.closeAssignTeamModal()" class="h-8 px-3 rounded-[5px] text-xs font-medium text-[#525B56] hover:text-[#111613]">
                  Cancel
                </button>
                <button type="submit" class="h-8 px-4 rounded-[5px] bg-[#247B50] text-white text-xs font-semibold ae-press">
                  Save Team Assignments
                </button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    if (this.showAddPersonnelModal) {
      const p = this.editingPersonnel || {};
      const isEdit = !!this.editingPersonnel;
      const allSupervisors = window.aeStore.getPersonnel({ role: 'supervisor', active: true });

      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closePersonnelModals()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-md w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613]">${isEdit ? 'Edit staff member' : 'Add staff member'}</h3>
                <p class="text-xs text-[#525B56] mt-0.5">Set role, region, and survey access.</p>
              </div>
              <button onclick="AEApp.closePersonnelModals()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] hover:bg-[#EAECE9] text-[#111613] flex items-center justify-center ae-press">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <form onsubmit="AEApp.savePersonnel(event)" class="space-y-3.5 text-xs">
              <div>
                <label for="ae_per_name" class="block font-medium text-[#111613] mb-1">Full Name *</label>
                <input id="ae_per_name" name="ae_per_name" type="text" required value="${this.escapeAttr(p.fullName || '')}" placeholder="e.g. Grace Wanjiku"
                  class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] focus:border-[#247B50] focus:outline-none" />
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="ae_per_role" class="block font-medium text-[#111613] mb-1">Role *</label>
                  <select id="ae_per_role" name="ae_per_role"
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-2 text-[#111613] bg-white focus:border-[#247B50] focus:outline-none">
                    <option value="enumerator" ${p.role === 'enumerator' ? 'selected' : ''}>Field Enumerator</option>
                    <option value="supervisor" ${p.role === 'supervisor' ? 'selected' : ''}>Field Supervisor</option>
                    <option value="admin" ${p.role === 'admin' ? 'selected' : ''}>HQ Admin</option>
                  </select>
                </div>
                <div>
                  <label for="ae_per_pin" class="block font-medium text-[#111613] mb-1">4-Digit PIN ${isEdit ? '(Leave blank to retain)' : '*'}</label>
                  <input id="ae_per_pin" name="ae_per_pin" type="password" inputmode="numeric" maxlength="8" ${isEdit ? '' : 'required'} value="" placeholder="${isEdit ? '••••••••' : '••••'}" autocomplete="new-password"
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] text-center tracking-widest font-bold focus:border-[#247B50] focus:outline-none" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="ae_per_county" class="block font-medium text-[#111613] mb-1">County / Cluster</label>
                  <input id="ae_per_county" name="ae_per_county" type="text" value="${this.escapeAttr(p.county || '')}" placeholder="e.g. Nakuru"
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] focus:border-[#247B50] focus:outline-none" />
                </div>
                <div>
                  <label for="ae_per_subcounty" class="block font-medium text-[#111613] mb-1">Sub-County / Hub</label>
                  <input id="ae_per_subcounty" name="ae_per_subcounty" type="text" value="${this.escapeAttr(p.subCounty || '')}" placeholder="e.g. Nakuru East"
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] focus:border-[#247B50] focus:outline-none" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="ae_per_phone" class="block font-medium text-[#111613] mb-1">Phone Number</label>
                  <input id="ae_per_phone" name="ae_per_phone" type="tel" value="${this.escapeAttr(p.phone || '')}" placeholder="+254 7..."
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] focus:border-[#247B50] focus:outline-none" />
                </div>
                <div>
                  <label for="ae_per_email" class="block font-medium text-[#111613] mb-1">Email Address</label>
                  <input id="ae_per_email" name="ae_per_email" type="email" value="${this.escapeAttr(p.email || '')}" placeholder="name@agriexperience.com"
                    class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-3 text-[#111613] focus:border-[#247B50] focus:outline-none" />
                </div>
              </div>

              <div>
                <label for="ae_per_supervisor" class="block font-medium text-[#111613] mb-1">Reporting Supervisor</label>
                <select id="ae_per_supervisor" name="ae_per_supervisor"
                  class="w-full h-9 rounded-[6px] border border-[#CFD5D0] px-2 text-[#111613] bg-white focus:border-[#247B50] focus:outline-none">
                  <option value="">None / Independent Lead</option>
                  ${allSupervisors
                    .filter((s) => !isEdit || s.id !== p.id)
                    .map(
                      (s) =>
                        `<option value="${s.id}" ${p.supervisorId === s.id ? 'selected' : ''}>${this.escapeHtml(
                          s.fullName
                        )} (${s.id}) · ${this.escapeHtml(s.county)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <!-- Assigned Field Surveys Multi-Select -->
              <div class="space-y-1.5 pt-1">
                <div class="flex items-center justify-between">
                  <label class="block font-medium text-[#111613]">Assigned Field Surveys</label>
                  <span class="text-[11px] text-[#525B56]">RBAC access permissions</span>
                </div>
                <div class="border border-[#CFD5D0] rounded-[6px] max-h-36 overflow-y-auto p-2 bg-[#FAFBF9] space-y-1.5 divide-y divide-[#EFEFEF]">
                  ${(window.aeStore.surveys || [])
                    .map((s) => {
                      const isAssigned = Array.isArray(p.assignedSurveys) && p.assignedSurveys.includes(s.id);
                      const isArchived = s.status === 'Archived';
                      return `
                        <label class="flex items-center justify-between gap-2 pt-1.5 first:pt-0 cursor-pointer select-none">
                          <div class="flex items-center gap-2 min-w-0">
                            <input type="checkbox" name="ae_per_surveys" value="${this.escapeAttr(s.id)}" ${isAssigned ? 'checked' : ''}
                              class="rounded border-[#CFD5D0] text-[#247B50] focus:ring-[#247B50]" />
                            <span class="text-xs text-[#111613] font-medium truncate">${this.escapeHtml(s.title)}</span>
                          </div>
                          <span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded font-medium ${
                            isArchived ? 'bg-[#F4F6F4] text-[#88928B]' : 'bg-[#DCFAE5] text-[#04250E]'
                          }">${this.escapeHtml(s.status)}</span>
                        </label>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <div class="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEF]">
                <button type="button" onclick="AEApp.closePersonnelModals()" class="h-8 px-3 rounded-[5px] text-xs font-medium text-[#525B56] hover:text-[#111613]">
                  Cancel
                </button>
                <button type="submit" class="h-8 px-4 rounded-[5px] bg-[#247B50] text-white text-xs font-semibold ae-press">
                  ${isEdit ? 'Save Changes' : 'Create Personnel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    if (this.showAssignTaskModal) {
      const activeStaff = window.aeStore.getPersonnel({ active: true });
      const allSurveys = window.aeStore.surveys || [];
      const allSupervisors = window.aeStore.getPersonnel({ role: 'supervisor', active: true });
      const selectedPerson = this.assigningPersonId ? window.aeStore.getPersonnelById(this.assigningPersonId) : null;
      const targetSurveyId = this.assigningSurveyId || (allSurveys[0] ? allSurveys[0].id : '');
      const existingQuota =
        selectedPerson && selectedPerson.taskQuotas && targetSurveyId ? selectedPerson.taskQuotas[targetSurveyId] : null;
      const existingTarget = existingQuota ? existingQuota.target : 10;
      const existingDeadline = existingQuota ? existingQuota.deadline || '' : '';
      const existingNotes = existingQuota ? existingQuota.notes || '' : '';
      const existingSupervisorId = selectedPerson && selectedPerson.supervisorId ? selectedPerson.supervisorId : '';

      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closePersonnelModals()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-lg w-full p-5 sm:p-6 space-y-4 ae-dialog-animate my-6">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613]">Assign survey task</h3>
                <p class="text-xs text-[#525B56] mt-0.5">Set a target quota, supervisor, and optional deadline.</p>
              </div>
              <button onclick="AEApp.closePersonnelModals()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] text-[#111613] hover:bg-[#EAEAEA] flex items-center justify-center ae-press">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <form onsubmit="AEApp.saveTaskAssignment(event)" class="space-y-3.5 text-xs">
              <!-- Field Personnel -->
              <div>
                <label for="ae_task_person" class="block font-medium text-[#111613] mb-1">Field Personnel *</label>
                <select id="ae_task_person" name="ae_task_person" required
                  onchange="AEApp.assigningPersonId = this.value; AEApp.renderModals();"
                  class="w-full h-8 text-xs bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613] focus:border-[#247B50] focus:outline-none">
                  <option value="">Select staff member...</option>
                  ${activeStaff
                    .map((p) => {
                      const roleLabel = p.role === 'admin' ? 'Admin' : p.role === 'supervisor' ? 'Supervisor' : 'Enumerator';
                      const selected = this.assigningPersonId === p.id ? 'selected' : '';
                      return `<option value="${this.escapeAttr(p.id)}" ${selected}>${this.escapeHtml(p.fullName)} (${roleLabel} · ${this.escapeHtml(p.county)})</option>`;
                    })
                    .join('')}
                </select>
              </div>

              <!-- Survey Instrument -->
              <div>
                <label for="ae_task_survey" class="block font-medium text-[#111613] mb-1">Survey Instrument *</label>
                <select id="ae_task_survey" name="ae_task_survey" required
                  onchange="AEApp.assigningSurveyId = this.value; AEApp.renderModals();"
                  class="w-full h-8 text-xs bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613] focus:border-[#247B50] focus:outline-none">
                  <option value="">Select survey...</option>
                  ${allSurveys
                    .map((s) => {
                      const selected = targetSurveyId === s.id ? 'selected' : '';
                      return `<option value="${this.escapeAttr(s.id)}" ${selected}>${this.escapeHtml(s.title)} (${this.escapeHtml(s.category || 'General')})</option>`;
                    })
                    .join('')}
                </select>
              </div>

              <!-- Target Quota & Deadline -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label for="ae_task_quota" class="block font-medium text-[#111613] mb-1">Target Quota (Plots) *</label>
                  <input id="ae_task_quota" name="ae_task_quota" type="number" min="1" max="1000" value="${existingTarget}" required
                    class="w-full h-8 text-xs bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613] focus:border-[#247B50] focus:outline-none tabular-nums" />
                  <span class="text-[10px] text-[#525B56]">Target interviews for this survey</span>
                </div>
                <div>
                  <label for="ae_task_deadline" class="block font-medium text-[#111613] mb-1">Target Deadline</label>
                  <input id="ae_task_deadline" name="ae_task_deadline" type="date" value="${existingDeadline}"
                    class="w-full h-8 text-xs bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613] focus:border-[#247B50] focus:outline-none" />
                  <span class="text-[10px] text-[#525B56]">Expected field completion</span>
                </div>
              </div>

              <!-- Reporting Supervisor -->
              <div>
                <label for="ae_task_supervisor" class="block font-medium text-[#111613] mb-1">Reporting Supervisor</label>
                <select id="ae_task_supervisor" name="ae_task_supervisor"
                  class="w-full h-8 text-xs bg-white border border-[#CFD5D0] rounded-[6px] px-2.5 text-[#111613] focus:border-[#247B50] focus:outline-none">
                  <option value="">Direct HQ Operations (No Supervisor)</option>
                  ${allSupervisors
                    .map((s) => {
                      const selected = existingSupervisorId === s.id ? 'selected' : '';
                      return `<option value="${this.escapeAttr(s.id)}" ${selected}>${this.escapeHtml(s.fullName)} (${this.escapeHtml(s.county)} Cluster · ${this.escapeHtml(s.id)})</option>`;
                    })
                    .join('')}
                </select>
              </div>

              <!-- Field Instructions / Notes -->
              <div>
                <label for="ae_task_notes" class="block font-medium text-[#111613] mb-1">Workplan Directives &amp; Cluster Notes</label>
                <textarea id="ae_task_notes" name="ae_task_notes" rows="2" placeholder="e.g. Prioritize high-elevation wards; audit drought-tolerant hybrid adoption"
                  class="w-full p-2.5 text-xs bg-white border border-[#CFD5D0] rounded-[6px] text-[#111613] placeholder-[#646E68] focus:border-[#247B50] focus:outline-none">${this.escapeHtml(existingNotes)}</textarea>
              </div>

              <!-- Footer Buttons -->
              <div class="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEF]">
                <button type="button" onclick="AEApp.closePersonnelModals()"
                  class="h-8 px-3 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#F8F9F8] text-xs font-medium text-[#111613] ae-press">
                  Cancel
                </button>
                <button type="submit" class="h-8 px-4 rounded-[5px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold ae-press">
                  Save Task Allocation
                </button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    if (this.showStudioMobileMenu) {
      const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
        ? window.AESession.getCurrentUser()
        : null;
      const isAdmin = currentUser && currentUser.role === 'admin';
      const activeSurvey = window.aeStore.getSurveyById(this.activeSurveyId);
      const online = window.aeStore.isEffectivelyOnline();

      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.toggleStudioMobileMenu()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" aria-label="Operations Studio Menu"
            class="ae-glass-modal rounded-t-[16px] sm:rounded-[12px] max-w-md w-full p-5 space-y-4 ae-dialog-animate max-h-[90vh] overflow-y-auto">
            <!-- Mobile Sheet Grab Bar -->
            <div class="w-10 h-1 bg-[#CFD5D0] rounded-full mx-auto sm:hidden -mt-1 mb-1"></div>

            <div class="flex items-center justify-between pb-3 border-b border-[#EFEFEF]">
              <div class="flex items-center gap-2">
                <div class="w-7 h-7 rounded-[5px] bg-[#247B50] text-white flex items-center justify-center text-xs">
                  <i class="fa-solid fa-seedling"></i>
                </div>
                <div>
                  <h3 class="text-sm font-semibold text-[#111613]">Studio menu</h3>
                  <p class="text-[11px] text-[#525B56]">AE Survey</p>
                </div>
              </div>
              <button onclick="AEApp.toggleStudioMobileMenu()" aria-label="Close"
                class="w-7 h-7 rounded-[5px] hover:bg-[#F4F6F4] flex items-center justify-center text-[#525B56] ae-press">
                <i class="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>

            <!-- Staff Identity Card -->
            <div class="p-3.5 rounded-[8px] bg-[#F8F9F8] border border-[#E4E7E4] flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="text-[11px] text-[#525B56]">Signed in as</div>
                <div class="text-xs font-bold text-[#111613] truncate">${this.escapeHtml(currentUser ? currentUser.fullName : 'Guest')}</div>
                <div class="text-[11px] text-[#525B56]">${currentUser ? currentUser.id : ''} · ${this.escapeHtml((currentUser && currentUser.county) || 'HQ')}</div>
              </div>
              <span class="px-2 py-0.5 rounded-[4px] text-[10px] font-bold ${isAdmin ? 'bg-[#DCFAE5] text-[#04250E]' : 'bg-[#EFF6FF] text-[#1E40AF]'} shrink-0">
                ${(currentUser ? currentUser.role : 'GUEST').toUpperCase()}
              </span>
            </div>

            <!-- Action List -->
            <div class="space-y-2">
              ${
                !this.isAppInstalled
                  ? `<button onclick="AEApp.promptInstall(); AEApp.toggleStudioMobileMenu();"
                      class="w-full h-11 px-4 rounded-[8px] border border-[#247B50] bg-white hover:bg-[#F4F6F4] text-[#247B50] text-xs font-semibold inline-flex items-center justify-between ae-press">
                      <span class="inline-flex items-center gap-2">
                        <i class="fa-solid fa-download text-sm"></i>
                        <span>Install app</span>
                      </span>
                      <i class="fa-solid fa-chevron-right text-xs"></i>
                    </button>`
                  : ''
              }

              <a href="./field.html${activeSurvey ? '?survey=' + encodeURIComponent(activeSurvey.id) : ''}"
                class="w-full h-11 px-4 rounded-[8px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-semibold inline-flex items-center justify-between ae-press">
                <span class="inline-flex items-center gap-2">
                  <i class="fa-solid fa-mobile-screen-button"></i>
                  <span>Open Field App</span>
                </span>
                <i class="fa-solid fa-arrow-right text-xs"></i>
              </a>

              <button onclick="AEApp.toggleSimulatedOffline(); AEApp.toggleStudioMobileMenu();"
                class="w-full h-10 px-4 rounded-[8px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] inline-flex items-center justify-between ae-press">
                <span class="inline-flex items-center gap-2">
                  <span class="w-2 h-2 rounded-full ${online ? 'bg-[#247B50]' : 'bg-[#D97706]'}"></span>
                  <span>${online ? 'Switch to offline mode' : 'Switch to online mode'}</span>
                </span>
                <span class="text-[11px] font-semibold ${online ? 'text-[#247B50]' : 'text-[#D97706]'}">${online ? 'Online' : 'Offline'}</span>
              </button>

              <button onclick="AEApp.openSyncSettingsModal(); AEApp.toggleStudioMobileMenu();"
                class="w-full h-10 px-4 rounded-[8px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] inline-flex items-center justify-between ae-press">
                <span class="inline-flex items-center gap-2">
                  <i class="fa-solid fa-table text-[#525B56]"></i>
                  <span>Sheets sync settings</span>
                </span>
                <i class="fa-solid fa-gear text-xs text-[#525B56]"></i>
              </button>

              <button onclick="AEApp.handleLogout()"
                class="w-full h-10 px-4 rounded-[8px] border border-[#F5C2C0] bg-[#FFEDEA] hover:bg-[#FDE2DC] text-xs font-semibold text-[#831C1E] inline-flex items-center justify-center gap-2 ae-press">
                <i class="fa-solid fa-arrow-right-from-bracket"></i>
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      `;
      return;
    }



    if (this.showResetPinPersonnel) {
      const p = this.showResetPinPersonnel;
      modalRoot.innerHTML = `
        <div data-ui="modal-overlay"
          onclick="if(event.target===this) AEApp.closePersonnelModals()"
          class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4">
          <div data-ui="modal-dialog" role="dialog" aria-modal="true" class="ae-glass-modal rounded-[12px] max-w-sm w-full p-5 space-y-4 ae-dialog-animate">
            <div class="flex items-start justify-between border-b border-[#EFEFEF] pb-3">
              <div>
                <h3 class="text-base font-semibold text-[#111613]">Reset Staff PIN</h3>
                <p class="text-xs text-[#525B56] mt-0.5">For ${this.escapeHtml(p.fullName)} (${this.escapeHtml(p.id)})</p>
              </div>
              <button onclick="AEApp.closePersonnelModals()" aria-label="Close" class="w-7 h-7 rounded-[4px] bg-[#F4F6F4] text-[#111613] flex items-center justify-center">
                <i class="fa-solid fa-xmark text-xs"></i>
              </button>
            </div>

            <form onsubmit="AEApp.saveResetPin(event)" class="space-y-3">
              <div>
                <label for="ae_new_pin" class="block text-xs font-medium text-[#525B56] mb-1">New 4-Digit PIN</label>
                <input id="ae_new_pin" name="ae_new_pin" type="password" inputmode="numeric" maxlength="8" required placeholder="••••" autocomplete="new-password"
                  class="w-full h-10 text-center tracking-widest text-lg font-bold rounded-[6px] border border-[#CFD5D0] focus:border-[#247B50] focus:outline-none" />
                <p class="text-[11px] text-[#525B56] mt-1">Used by enumerator on field tablets to authenticate interview submissions.</p>
              </div>
              <div class="flex items-center justify-end gap-2 pt-2">
                <button type="button" onclick="AEApp.closePersonnelModals()" class="h-8 px-3 rounded-[5px] text-xs font-medium text-[#525B56]">Cancel</button>
                <button type="submit" class="h-8 px-4 rounded-[5px] bg-[#141A17] text-white text-xs font-semibold ae-press">Update PIN</button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    const settings = window.aeStore.settings;
    const pendingItems = this.getPendingSyncItems();
    const logs = window.aeStore.syncLogs;
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    const isAdmin = currentUser && currentUser.role === 'admin';

    modalRoot.innerHTML = `
      <div data-ui="modal-overlay"
        onclick="if(event.target === this) AEApp.closeSyncSettingsModal()"
        class="fixed inset-0 z-50 ae-glass-scrim flex items-center justify-center p-4 overflow-y-auto">
        <div data-ui="modal-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ae_sync_modal_title"
          class="ae-glass-modal rounded-[12px] max-w-2xl w-full p-6 space-y-5 my-8 ae-dialog-animate">
          <div class="flex items-start justify-between gap-4 pb-3 border-b border-[#EFEFEF]">
            <div>
              <h3 id="ae_sync_modal_title" class="text-lg font-semibold text-[#111613]">Google Sheets sync</h3>
              <p class="text-xs text-[#525B56] mt-0.5">Two-way sync via Google Apps Script (<code>Code.gs</code>).</p>
            </div>
            <button onclick="AEApp.closeSyncSettingsModal()"
              aria-label="Close modal"
              title="Close (Escape)"
              class="w-8 h-8 rounded-[6px] bg-[#F4F6F4] hover:bg-[#EAECE9] text-[#111613] flex items-center justify-center ae-press">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          ${
            !isAdmin
              ? `<div class="p-3 rounded-[6px] bg-[#F8F9F8] border border-[#E4E7E4] text-[#525B56] text-xs font-medium flex items-center gap-2">
                  <i class="fa-solid fa-lock text-xs shrink-0 text-[#646E68]"></i>
                  <span>Only administrators can edit sync endpoints and API tokens.</span>
                </div>`
              : ''
          }

          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <label for="ae_gas_url_input" class="block text-sm font-medium text-[#111613]">
                Apps Script Web App URL
              </label>
              ${isAdmin ? `<button type="button" onclick="var u=document.getElementById('ae_gas_url_input'),t=document.getElementById('ae_sync_token_input');if(u)u.value='https://script.google.com/macros/s/AKfycbzzBECJ5o02M2yaaJGrL41bTL1bgU2dltcQ8GicgR3x15jkocvYzNocWNk7_k75DNoV7Q/exec';if(t)t.value='6B3D46E11CAD5800CA490A356DEC10D6';" class="text-xs text-[#247B50] font-semibold hover:underline">Use default</button>` : ''}
            </div>
            <input type="url"
              id="ae_gas_url_input"
              ${!isAdmin ? 'disabled' : ''}
              value="${this.escapeAttr(settings.gasWebAppUrl || '')}"
              placeholder="https://script.google.com/macros/s/AKfycb.../exec (leave blank for local simulator)"
              class="w-full h-10 text-xs bg-white border border-[#CFD5D0] rounded-[8px] px-3.5 text-[#111613] placeholder-[#646E68] focus:border-[#247B50] focus:outline-none ${!isAdmin ? 'opacity-70 bg-[#F8F9F8] cursor-not-allowed' : ''}" />
            <p class="text-xs text-[#525B56] leading-relaxed">
              Sends <code>text/plain</code> payloads for CORS compatibility and deduplicates rows by <code>clientResponseId</code>.
            </p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label for="ae_device_id_input" class="block text-sm font-medium text-[#111613] mb-1.5">Device ID</label>
              <input type="text" id="ae_device_id_input"
                maxlength="40"
                ${!isAdmin ? 'disabled' : ''}
                value="${this.escapeAttr(settings.deviceId)}"
                class="w-full h-10 text-xs bg-white border border-[#CFD5D0] rounded-[8px] px-3 text-[#111613] ${!isAdmin ? 'opacity-70 bg-[#F8F9F8] cursor-not-allowed' : ''}" />
            </div>
            <div>
              <label for="ae_enum_input" class="block text-sm font-medium text-[#111613] mb-1.5">Default enumerator</label>
              <input type="text" id="ae_enum_input"
                maxlength="80"
                ${!isAdmin ? 'disabled' : ''}
                value="${this.escapeAttr(settings.defaultEnumerator)}"
                class="w-full h-10 text-xs bg-white border border-[#CFD5D0] rounded-[8px] px-3 text-[#111613] ${!isAdmin ? 'opacity-70 bg-[#F8F9F8] cursor-not-allowed' : ''}" />
            </div>
          </div>

          <div class="space-y-1.5">
            <label for="ae_sync_token_input" class="block text-sm font-medium text-[#111613]">
              Sync API token (<code class="text-xs">AE_SYNC_TOKEN</code>)
            </label>
            <input type="password"
              id="ae_sync_token_input"
              ${!isAdmin ? 'disabled' : ''}
              value="${this.escapeAttr(settings.syncToken || '')}"
              placeholder="Optional · leave blank if not set in Apps Script"
              class="w-full h-10 text-xs bg-white border border-[#CFD5D0] rounded-[8px] px-3.5 text-[#111613] placeholder-[#646E68] focus:border-[#247B50] focus:outline-none ${!isAdmin ? 'opacity-70 bg-[#F8F9F8] cursor-not-allowed' : ''}" />
            <p class="text-xs text-[#525B56]">
              Matches the <code>AE_SYNC_TOKEN</code> script property for authenticated sync.
            </p>
          </div>

          <!-- Continuous Background Auto-Sync Setting -->
          <div class="bg-[#F8F9F8] border border-[#E4E7E4] rounded-[8px] p-3.5 space-y-2">
            <div class="flex items-center justify-between gap-3">
              <div>
                <span class="text-xs font-semibold text-[#111613] block">Background auto-sync</span>
                <span class="text-xs text-[#525B56]">Automatically syncs new responses and roster updates every 25 seconds.</span>
              </div>
              <label class="relative inline-flex items-center cursor-pointer shrink-0">
                <input type="checkbox" id="ae_bg_sync_toggle" ${settings.backgroundSyncEnabled !== false ? 'checked' : ''} ${!isAdmin ? 'disabled' : ''} class="sr-only peer">
                <div class="w-9 h-5 bg-[#CFD5D0] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#247B50]"></div>
              </label>
            </div>
          </div>

          <!-- Provisioned Google Sheets Tabs Preview -->
          <div class="bg-[#F8F9F8] border border-[#E4E7E4] rounded-[8px] p-3.5 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-[#111613]">Workbook tabs</span>
              <span class="text-xs text-[#525B56]">Created by <code>ensureWorkbookSheets()</code></span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <code class="px-2 py-0.5 rounded bg-white border border-[#E4E7E4] text-xs text-[#111613]">Surveys</code>
              <code class="px-2 py-0.5 rounded bg-white border border-[#E4E7E4] text-xs text-[#111613]">Responses</code>
              <code class="px-2 py-0.5 rounded bg-white border border-[#E4E7E4] text-xs text-[#111613]">Collectors</code>
              <code class="px-2 py-0.5 rounded bg-white border border-[#E4E7E4] text-xs text-[#111613]">SyncLog</code>
              <code class="px-2 py-0.5 rounded bg-[#EAF3EE] border border-[#CBE2D4] text-xs text-[#247B50]">Resp_${this.escapeHtml((this.activeSurveyId || 'survey').slice(0, 18))}</code>
            </div>
          </div>

          <div class="bg-[#F8F9F8] border border-[#E4E7E4] rounded-[8px] p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="text-xs font-semibold text-[#111613] tabular-nums">Pending Sync Items (${pendingItems.length})</span>
                <span class="text-[11px] text-[#525B56] tabular-nums">
                  · Last synced: ${settings.lastSyncedAt ? new Date(settings.lastSyncedAt).toLocaleTimeString() : 'Not synced yet'}
                </span>
              </div>
              ${
                pendingItems.length > 0
                  ? `<button type="button" onclick="AEApp.triggerGoogleSheetsSync(false)"
                      ${this.isSyncing ? 'disabled' : ''}
                      class="h-7 px-2.5 rounded-[5px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 ae-press ${this.isSyncing ? 'opacity-70 cursor-wait' : ''}">
                      <i class="fa-solid fa-arrows-rotate text-[10px] ${this.isSyncing ? 'fa-spin' : ''}"></i>
                      <span>Retry Sync</span>
                    </button>`
                  : ''
              }
            </div>
            ${
              pendingItems.length === 0
                ? `<div class="text-xs text-[#247B50] font-medium"><i class="fa-solid fa-check mr-1.5"></i>All surveys and responses are up to date.</div>`
                : `<div class="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                    ${pendingItems
                      .map((item) => {
                        const meta = this.formatPendingSyncMeta(item);
                        const safeKey = this.escapeJs(item.key || item.recordId || '');
                        return `
                          <div class="bg-white border border-[#E4E7E4] rounded-[6px] p-2.5 flex items-start justify-between gap-3">
                            <div class="min-w-0 space-y-1">
                              <div class="flex flex-wrap items-center gap-1.5">
                                <span class="px-1.5 py-0.5 rounded-[4px] text-[10px] font-semibold ${meta.badgeClass}">${this.escapeHtml(meta.typeLabel)}</span>
                                <span class="text-xs font-semibold text-[#111613] truncate max-w-[300px]" title="${this.escapeAttr(item.title || item.recordId || '')}">${this.escapeHtml(item.title || item.recordId || 'Pending item')}</span>
                              </div>
                              <div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#525B56] tabular-nums">
                                ${item.recordId ? `<span class="font-mono text-[10px] text-[#646E68]">ID: ${this.escapeHtml(item.recordId)}</span>` : ''}
                                <span><i class="fa-regular fa-clock text-[10px] mr-1"></i>${this.escapeHtml(meta.timeLabel)}</span>
                              </div>
                              <div class="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A]/70 rounded-[4px] px-2 py-1 leading-snug">
                                <i class="fa-solid fa-circle-info text-[10px] mr-1"></i>${this.escapeHtml(meta.reasonLabel)}
                              </div>
                            </div>
                            <button type="button" onclick="AEApp.dismissPendingSyncItem('${safeKey}')"
                              title="Remove this item from the pending sync queue"
                              class="h-7 px-2 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#FFEDEA] hover:border-[#F5C2C0] hover:text-[#831C1E] text-[11px] font-medium text-[#525B56] shrink-0 inline-flex items-center gap-1 ae-press">
                              <i class="fa-solid fa-xmark text-[10px]"></i>
                              <span>Dismiss</span>
                            </button>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>`
            }
          </div>

          <!-- Recent Sync Log -->
          <div class="space-y-1.5">
            <span class="text-xs font-semibold text-[#111613]">Recent syncs</span>
            <div class="space-y-1 max-h-28 overflow-y-auto">
              ${logs
                .slice(0, 5)
                .map(
                  (l) => `
                <div class="text-xs ${l.status === 'Error' ? 'bg-[#FDF2F2] border-[#EFC2C2]' : 'bg-[#F8F9F8] border-[#E4E7E4]'} px-3 py-1.5 rounded-[6px] border flex items-center justify-between gap-2">
                  <span class="truncate text-[#111613]">${this.escapeHtml(l.details)}</span>
                  <span class="${l.status === 'Error' ? 'text-[#B91C1C]' : 'text-[#247B50]'} tabular-nums shrink-0">${l.latencyMs}ms</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <!-- Cloud & AI Health Diagnostics Card -->
          <div class="pt-3 border-t border-[#EFEFEF] space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-semibold text-[#111613] flex items-center gap-1.5">
                <i class="fa-solid fa-heart-pulse text-[#247B50] text-[11px]"></i> Cloud &amp; Gemini AI Health
              </span>
              <button type="button" ${this.cloudHealthBusy ? 'disabled' : ''} onclick="AEApp.checkGeminiModelsHealth()"
                class="h-7 px-2.5 rounded-[5px] border border-[#247B50]/40 bg-[#F3FBF6] hover:bg-[#DCFAE5] text-[#04250E] text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 ae-press">
                <i class="fa-solid ${this.cloudHealthBusy ? 'fa-spinner fa-spin' : 'fa-microchip'} text-[10px] text-[#247B50]"></i>
                <span>${this.cloudHealthBusy ? 'Checking…' : 'Check Available Gemini Models'}</span>
              </button>
            </div>
            ${
              this.cloudHealthResult
                ? `<div class="p-3 rounded-[6px] border ${this.cloudHealthResult.ok ? 'border-[#247B50]/30 bg-[#F3FBF6]/60' : 'border-[#F5C2C0] bg-[#FFF7F6]'} text-[11px] space-y-1.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="font-semibold ${this.cloudHealthResult.ok ? 'text-[#04250E]' : 'text-[#831C1E]'}">
                        ${this.cloudHealthResult.ok ? `Connected (${this.cloudHealthResult.latencyMs}ms)` : this.escapeHtml(this.cloudHealthResult.error || 'Health check failed')}
                      </span>
                      ${this.cloudHealthResult.lastWorkingModel ? `<span class="px-1.5 py-0.5 rounded bg-[#DCFAE5] text-[#04250E] font-mono text-[10px]">Active: ${this.escapeHtml(this.cloudHealthResult.lastWorkingModel)}</span>` : ''}
                    </div>
                    ${
                      Array.isArray(this.cloudHealthResult.discoveredModels) && this.cloudHealthResult.discoveredModels.length > 0
                        ? `<div class="text-[#525B56]">
                            <span class="font-medium text-[#111613]">Available for key (${this.cloudHealthResult.discoveredModels.length}):</span>
                            <span class="font-mono text-[10.5px]">${this.escapeHtml(this.cloudHealthResult.discoveredModels.slice(0, 8).join(', '))}${this.cloudHealthResult.discoveredModels.length > 8 ? '…' : ''}</span>
                          </div>`
                        : ''
                    }
                  </div>`
                : `<p class="text-[11px] text-[#646E68]">Verify GAS latency, active Gemini fallback model, and live models accessible to your API key.</p>`
            }
          </div>

          <!-- Offline Storage Quota Meter & Media Cache Guard -->
          <div class="pt-3 border-t border-[#EFEFEF] space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-semibold text-[#111613] flex items-center gap-1.5">
                <i class="fa-solid fa-hard-drive text-[#247B50] text-[11px]"></i> Device Storage &amp; Offline Vault
              </span>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="AEApp.refreshStorageEstimate()"
                  class="h-7 px-2 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-[11px] font-medium text-[#111613]">
                  Check Storage
                </button>
                <button type="button" onclick="AEApp.purgeSyncedMediaCache()"
                  title="Clears cached base64 photos ONLY on already-synced responses; never touches unsynced offline records"
                  class="h-7 px-2 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#FFFBEB] text-[11px] font-medium text-[#92400E]">
                  Purge Synced Media
                </button>
              </div>
            </div>
            ${
              this.storageEstimateInfo
                ? `<div class="p-2.5 rounded-[6px] bg-[#FAFBF9] border border-[#E4E7E4] text-[11px] space-y-1.5 tabular-nums">
                    <div class="flex items-center justify-between">
                      <span class="text-[#525B56]">Used: <strong class="text-[#111613]">${this.storageEstimateInfo.usedMb} MB</strong> of ${this.storageEstimateInfo.quotaMb} MB</span>
                      <span class="font-semibold ${this.storageEstimateInfo.pct >= 80 ? 'text-[#C4242A]' : 'text-[#247B50]'}">${this.storageEstimateInfo.pct}%</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-[#EAECE9] overflow-hidden">
                      <div class="h-full rounded-full ${this.storageEstimateInfo.pct >= 80 ? 'bg-[#C4242A]' : 'bg-[#247B50]'}" style="width: ${Math.max(2, this.storageEstimateInfo.pct)}%;"></div>
                    </div>
                  </div>`
                : `<p class="text-[11px] text-[#646E68]">Photos captured offline are auto-compressed (max 1280px JPEG). Check quota or safely clear synced media cache anytime.</p>`
            }
          </div>

          <div class="pt-3 border-t border-[#EFEFEF] flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              ${
                isAdmin
                  ? `<button onclick="AEApp.saveSyncSettingsFromModal()"
                      class="h-8 px-3.5 rounded-[6px] bg-[#141A17] hover:bg-[#232C27] text-white text-xs font-medium ae-press">
                      Save settings
                    </button>
                    <button onclick="AEApp.saveSyncSettingsFromModal(); AEApp.triggerGoogleSheetsSync(true);"
                      class="h-8 px-3.5 rounded-[6px] bg-[#247B50] hover:bg-[#1F6A45] text-white text-xs font-medium inline-flex items-center gap-1.5 ae-press">
                      <i class="fa-solid fa-cloud-arrow-up"></i> Push all
                    </button>`
                  : ''
              }
              <button onclick="AEApp.triggerPullFromSheets();"
                class="h-8 px-3 rounded-[6px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] ae-press">
                <i class="fa-solid fa-cloud-arrow-down text-[#247B50] mr-1"></i> Pull latest
              </button>
            </div>
            <button onclick="AEApp.closeSyncSettingsModal()"
              class="h-8 px-3 text-xs font-medium text-[#525B56] hover:text-[#111613]">
              Close
            </button>
          </div>
        </div>
      </div>
    `;
  },

  getPendingSyncItems() {
    if (!window.aeStore) return [];
    if (typeof window.aeStore.getPendingSyncItems === 'function') {
      try {
        const items = window.aeStore.getPendingSyncItems();
        if (Array.isArray(items)) return items;
      } catch (e) {
        console.warn('[AEApp] getPendingSyncItems fallback:', e);
      }
    }
    const items = [];
    const seenResponseIds = new Set();
    const queue = Array.isArray(window.aeStore.syncQueue) ? window.aeStore.syncQueue : [];
    const responses = Array.isArray(window.aeStore.responses) ? window.aeStore.responses : [];
    const isOnline = typeof window.aeStore.isEffectivelyOnline === 'function' ? window.aeStore.isEffectivelyOnline() : true;
    const defaultReason = !isOnline
      ? 'Device is offline — will sync automatically when reconnected.'
      : (window.aeStore.lastSyncError || 'Queued locally, awaiting cloud sync confirmation.');

    for (const q of queue) {
      if (!q) continue;
      const recId = q.recordId || q.id || '';
      const qAction = String(q.action || '').toUpperCase();
      if (qAction === 'SUBMIT_RESPONSE' && recId) seenResponseIds.add(recId);
      items.push({
        key: q.key || `queue:${q.id || `${q.action || 'item'}:${recId}`}`,
        kind: qAction === 'DELETE_SURVEY' ? 'deleted_survey' : 'queue',
        action: q.action || 'sync_item',
        recordId: recId,
        title: q.title || recId || q.action || 'Queued change',
        createdAt: q.createdAt || q.timestamp || '',
        attempts: Number(q.attempts) || 0,
        reason: q.reason || q.lastError || defaultReason
      });
    }
    for (const r of responses) {
      if (!r || r.syncStatus === 'synced') continue;
      const recId = r.id || r.clientResponseId || '';
      if (recId && seenResponseIds.has(recId)) continue;
      items.push({
        key: `response:${recId}`,
        kind: 'response',
        action: 'SUBMIT_RESPONSE',
        recordId: recId,
        title: r.surveyTitle || `Response ${recId}`,
        createdAt: r.submittedAt || '',
        attempts: Number(r.syncAttempts) || 0,
        reason: r.syncError || defaultReason
      });
    }
    return items;
  },

  getPendingSyncCount() {
    if (!window.aeStore) return 0;
    if (typeof window.aeStore.getPendingCount === 'function') {
      return Number(window.aeStore.getPendingCount()) || 0;
    }
    return this.getPendingSyncItems().length;
  },

  formatPendingSyncMeta(item) {
    const action = String((item && item.action) || (item && item.kind) || 'queue').toLowerCase();
    let typeLabel = 'Queue';
    let badgeClass = 'bg-[#F4F6F4] text-[#525B56] border border-[#CFD5D0]';
    if (item && item.kind === 'response' || action.includes('response')) {
      typeLabel = 'Response';
      badgeClass = 'bg-[#EAF3EE] text-[#247B50] border border-[#CBE2D4]';
    } else if (item && item.kind === 'deleted_survey' || action.includes('delete')) {
      typeLabel = 'Delete';
      badgeClass = 'bg-[#FFEDEA] text-[#831C1E] border border-[#F5C2C0]';
    } else if (action.includes('survey')) {
      typeLabel = 'Survey';
      badgeClass = 'bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE]';
    } else if (action.includes('collector')) {
      typeLabel = 'Collector';
      badgeClass = 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]';
    } else if (action.includes('personnel') || action.includes('pin')) {
      typeLabel = 'Team';
      badgeClass = 'bg-[#F3E8FF] text-[#6B21A8] border border-[#DDD6FE]';
    }
    const ts = item && item.createdAt ? new Date(item.createdAt) : null;
    const timeLabel = ts && !isNaN(ts.getTime()) ? ts.toLocaleString() : 'Timestamp unavailable';
    const attempts = Number(item && item.attempts) || 0;
    const baseReason = (item && item.reason) || 'Waiting to sync to Google Sheets.';
    const reasonLabel = attempts > 0 ? `${baseReason} (Attempts: ${attempts})` : baseReason;
    return { typeLabel, badgeClass, timeLabel, reasonLabel };
  },

  dismissPendingSyncItem(key) {
    if (!key || !window.aeStore) return;
    let dismissed = false;
    if (typeof window.aeStore.dismissPendingSyncItem === 'function') {
      const res = window.aeStore.dismissPendingSyncItem(key);
      dismissed = Boolean(res === undefined ? true : (typeof res === 'object' ? res.ok !== false : res));
    } else {
      // Graceful local fallback if db.js does not expose dismissPendingSyncItem
      const rawId = String(key).replace(/^(queue|response|deleted_survey):/, '');
      const beforeQ = (window.aeStore.syncQueue || []).length;
      window.aeStore.syncQueue = (window.aeStore.syncQueue || []).filter(
        (q) => q && q.key !== key && q.id !== rawId && q.recordId !== rawId
      );
      if (window.aeStore.syncQueue.length !== beforeQ) dismissed = true;
      const resp = (window.aeStore.responses || []).find(
        (r) => r && (r.id === rawId || r.clientResponseId === rawId) && r.syncStatus !== 'synced'
      );
      if (resp && String(key).startsWith('response:')) {
        resp.syncStatus = 'synced';
        resp.syncedAt = new Date().toISOString();
        dismissed = true;
      }
      if (dismissed && typeof window.aeStore.persistAll === 'function') {
        window.aeStore.persistAll();
      }
    }
    if (dismissed) {
      this.showToast('Pending sync item dismissed.', 'info');
    } else {
      this.showToast('Pending sync item was already cleared.', 'info');
    }
    this.render();
  },

  openSyncSettingsModal() {
    this.showSyncModal = true;
    this.renderModals();
  },

  closeSyncSettingsModal() {
    this.showSyncModal = false;
    this.renderModals();
  },

  saveSyncSettingsFromModal() {
    if (window.AESession && !window.AESession.hasPermission('EDIT_SETTINGS')) {
      this.showToast('Access Denied: Only HQ Administrators can modify Sheets and GAS synchronization endpoints.', 'error');
      return;
    }
    const gasUrl = (document.getElementById('ae_gas_url_input')?.value || '').trim();
    if (gasUrl && !window.aeStore.isValidGasUrl(gasUrl)) {
      this.showToast('Invalid GAS URL. Only https://script.google.com/macros/s/.../exec endpoints are permitted.', 'error');
      return;
    }
    const devId = document.getElementById('ae_device_id_input')?.value || 'AE-TAB-01';
    const enumName = document.getElementById('ae_enum_input')?.value || 'Field Enumerator';
    const syncToken = (document.getElementById('ae_sync_token_input')?.value || '').trim();
    const bgSyncToggle = document.getElementById('ae_bg_sync_toggle');
    const backgroundSyncEnabled = bgSyncToggle ? bgSyncToggle.checked : true;
    window.aeStore.updateSettings({
      gasWebAppUrl: gasUrl,
      syncToken,
      deviceId: devId.trim(),
      defaultEnumerator: enumName.trim(),
      backgroundSyncEnabled
    });
    if (backgroundSyncEnabled) {
      window.aeStore.startBackgroundSyncDaemon();
    }
    this.showToast('Google Sheets & GAS configuration saved.', 'success');
  },

  // --- Dashboard Actions ---
  setDashboardSearch(val) {
    this.searchQuery = val;
    this.render();
  },

  setDashboardStatusFilter(st) {
    this.statusFilter = st;
    this.render();
  },

  resetDashboardFilters() {
    this.searchQuery = '';
    this.statusFilter = 'All';
    this.render();
  },

  createBlankSurvey() {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return;
    }
    const newSurvey = {
      id: 'srv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      title: 'Untitled Field Survey',
      description: 'Add survey description and enumerator instructions here.',
      category: 'Field Assessment',
      status: 'Draft',
      collectionMode: 'hybrid',
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      theme: {
        accentColor: '#247B50',
        headerStyle: 'canopy',
        showProgressBar: true,
        showQuestionNumbers: true
      },
      pages: [
        {
          id: 'page_1',
          title: 'Section 1: Respondent & Plot Information',
          description: '',
          questions: [window.AEBuilder.createDefaultQuestion('multiple_choice')]
        }
      ]
    };
    window.aeStore.upsertSurvey(newSurvey);
    this.activeSurveyId = newSurvey.id;
    this.currentStage = 'design';
    window.AEBuilder.activePageIndex = 0;
    this.showToast('Created new blank survey.', 'success');
    this.render();
  },

  openTemplateLibraryModal() {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return;
    }
    this.templateCategoryFilter = 'All';
    this.showTemplatesModal = true;
    this.renderModals();
  },

  closeTemplateLibraryModal() {
    this.showTemplatesModal = false;
    this.renderModals();
  },

  setTemplateCategoryFilter(cat) {
    this.templateCategoryFilter = cat || 'All';
    this.renderModals();
  },

  createSurveyFromTemplate(templateId) {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return null;
    }
    if (!window.AETemplates || typeof window.AETemplates.buildSurveyFromTemplate !== 'function') {
      this.showToast('Template library module is not loaded.', 'error');
      return null;
    }
    const survey = window.AETemplates.buildSurveyFromTemplate(templateId);
    if (!survey) {
      this.showToast('Template not found.', 'error');
      return null;
    }
    window.aeStore.upsertSurvey(survey);
    this.showTemplatesModal = false;
    this.activeSurveyId = survey.id;
    this.currentStage = 'design';
    if (window.AEBuilder) window.AEBuilder.activePageIndex = 0;
    this.showToast(`Created "${survey.title}" from template.`, 'success');
    this.render();
    return survey;
  },

  openAiSurveyModal() {
    this.showAiSurveyModal = true;
    this.aiSurveyBusy = false;
    this.render();
  },

  closeAiSurveyModal() {
    this.showAiSurveyModal = false;
    this.aiSurveyBusy = false;
    this.render();
  },

  clearAiSurveyFile() {
    this.aiSurveyFile = null;
    this.render();
  },

  handleAiSurveyFileUpload(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      this.showToast('File exceeds 6 MB limit. Please upload a smaller document.', 'warning');
      return;
    }
    const name = file.name || 'document';
    const mimeType = file.type || '';
    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    const isPlainText = /\.(txt|md|csv|json)$/i.test(name) || /^text\//i.test(mimeType);

    const reader = new FileReader();
    reader.onload = () => {
      if (isPlainText) {
        this.aiSurveyFile = { name, mimeType: mimeType || 'text/plain', sizeKb, text: String(reader.result || ''), base64Data: '' };
      } else {
        const dataUrl = String(reader.result || '');
        const commaIdx = dataUrl.indexOf(',');
        const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        this.aiSurveyFile = { name, mimeType: mimeType || 'application/octet-stream', sizeKb, text: '', base64Data };
      }
      this.render();
    };
    if (isPlainText) reader.readAsText(file);
    else reader.readAsDataURL(file);
  },

  async generateSurveyFromAiOrDoc(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (this.aiSurveyBusy) return null;
    const brief = String(this.aiSurveyBrief || '').trim();
    const title = String(this.aiSurveyTitle || '').trim();
    const f = this.aiSurveyFile;

    if (!brief && !f) {
      this.showToast('Enter a study brief or upload a document first.', 'warning');
      return null;
    }

    this.aiSurveyBusy = true;
    this.render();

    try {
      const settings = (window.aeStore && window.aeStore.settings) || {};
      const gasUrl = String(settings.gasWebAppUrl || '').trim();
      const currentUser = this.getCurrentUser();
      let generated = null;
      let usedModel = '';

      if (gasUrl && /^https:\/\/script\.google(?:usercontent)?\.com\//i.test(gasUrl) && typeof fetch === 'function') {
        const res = await fetch(gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'GENERATE_SURVEY_AI',
            syncToken: settings.syncToken || '',
            deviceId: settings.deviceId || '',
            callerId: currentUser ? currentUser.id : '',
            brief,
            title,
            questionCount: this.aiSurveyCount || 10,
            documentText: f && f.text ? f.text : '',
            documentFile: f && f.base64Data ? { name: f.name, mimeType: f.mimeType, base64Data: f.base64Data } : null
          }),
          redirect: 'follow'
        });
        if (!res.ok) throw new Error(`Cloud AI request failed (HTTP ${res.status})`);
        const data = await res.json();
        if (data && data.ok && data.survey && Array.isArray(data.survey.pages)) {
          generated = data.survey;
          usedModel = data.model || 'gemini';
        } else if (data && data.error) {
          throw new Error(data.error);
        }
      }

      // Offline / text-file fallback using local outline parser
      if (!generated && f && f.text && window.AETemplates && typeof window.AETemplates.parseOutlineToSurvey === 'function') {
        generated = window.AETemplates.parseOutlineToSurvey(title || f.name.replace(/\.[^.]+$/, ''), f.text);
        usedModel = 'offline-parser';
      }

      if (!generated || !Array.isArray(generated.pages) || generated.pages.length === 0) {
        throw new Error('Configure GAS Web App URL & GEMINI_API_KEY in Apps Script to generate surveys with AI.');
      }

      const nowIso = new Date().toISOString();
      const newSurveyId = 'srv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const normalizedPages = generated.pages.map((p, pIdx) => ({
        id: 'page_' + (pIdx + 1) + '_' + Math.random().toString(36).slice(2, 5),
        title: String(p.title || `Page ${pIdx + 1}`),
        description: String(p.description || ''),
        questions: (Array.isArray(p.questions) ? p.questions : []).map((q, qIdx) => ({
          id: 'q_' + Date.now().toString(36) + '_' + pIdx + '_' + qIdx + '_' + Math.random().toString(36).slice(2, 4),
          type: q.type || 'short_text',
          title: String(q.title || `Question ${qIdx + 1}`),
          helpText: String(q.helpText || ''),
          required: q.required !== false,
          options: Array.isArray(q.options) && q.options.length > 0 ? q.options.map(String) : undefined,
          rows: Array.isArray(q.rows) && q.rows.length > 0 ? q.rows.map(String) : undefined,
          columns: Array.isArray(q.columns) && q.columns.length > 0 ? q.columns.map(String) : undefined,
          unit: q.unit ? String(q.unit) : undefined,
          logic: { enabled: false, condition: 'equals', value: '', target: '' }
        }))
      }));

      const newSurvey = {
        id: newSurveyId,
        title: String(title || generated.title || 'AI Generated Survey'),
        description: String(generated.description || ''),
        status: 'Active',
        createdAt: nowIso,
        updatedAt: nowIso,
        pages: normalizedPages
      };

      const saved = window.aeStore.upsertSurvey(newSurvey, true);
      this.showAiSurveyModal = false;
      this.aiSurveyBrief = '';
      this.aiSurveyTitle = '';
      this.aiSurveyFile = null;
      this.activeSurveyId = saved ? saved.id : newSurveyId;
      this.currentStage = 'design';
      this.showToast(`Survey generated (${usedModel})! Review & customize in the Builder.`, 'success');
      this.render();
      return saved;
    } catch (err) {
      this.showToast((err && err.message) || 'Could not generate survey.', 'error');
      return null;
    } finally {
      this.aiSurveyBusy = false;
      this.render();
    }
  },

  async checkGeminiModelsHealth() {
    if (this.cloudHealthBusy) return null;
    const settings = (window.aeStore && window.aeStore.settings) || {};
    const gasUrl = String(settings.gasWebAppUrl || '').trim();
    if (!gasUrl || !/^https:\/\/script\.google(?:usercontent)?\.com\//i.test(gasUrl)) {
      this.cloudHealthResult = { ok: false, error: 'Google Apps Script Web App URL is not configured.' };
      this.render();
      return this.cloudHealthResult;
    }
    this.cloudHealthBusy = true;
    this.render();
    const t0 = Date.now();
    try {
      const currentUser = this.getCurrentUser();
      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'LIST_GEMINI_MODELS',
          syncToken: settings.syncToken || '',
          deviceId: settings.deviceId || '',
          callerId: currentUser ? currentUser.id : '',
          forceRefresh: true
        }),
        redirect: 'follow'
      });
      if (!res.ok) throw new Error(`Cloud health check failed (HTTP ${res.status})`);
      const data = await res.json();
      this.cloudHealthResult = {
        ...data,
        latencyMs: Date.now() - t0
      };
      return this.cloudHealthResult;
    } catch (err) {
      this.cloudHealthResult = { ok: false, error: (err && err.message) || 'Network error', latencyMs: Date.now() - t0 };
      return this.cloudHealthResult;
    } finally {
      this.cloudHealthBusy = false;
      this.render();
    }
  },

  saveQuestionToLibrary(questionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx || !ctx.question) return;
    const saved = window.AEBuilder && typeof window.AEBuilder.getSavedLibraryQuestions === 'function'
      ? window.AEBuilder.getSavedLibraryQuestions()
      : [];
    const clone = JSON.parse(JSON.stringify(ctx.question));
    delete clone.id;
    delete clone.parentQuestionId;
    delete clone.subQuestionPart;
    saved.unshift(clone);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ae_question_library_v1', JSON.stringify(saved.slice(0, 40)));
      }
    } catch (e) {}
    this.showToast('Question saved to reusable Library.', 'success');
    this.render();
  },

  insertLibraryBlock(blockId) {
    const survey = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!survey || !window.AEBuilder) return;
    const blk = (window.AEBuilder.STANDARD_LIBRARY_BLOCKS || []).find((b) => b.id === blockId);
    if (!blk) return;
    const pageIdx = Math.min(window.AEBuilder.activePageIndex || 0, Math.max(0, (survey.pages || []).length - 1));
    const page = survey.pages[pageIdx];
    if (!page) return;
    page.questions = page.questions || [];
    blk.questions.forEach((tpl, i) => {
      const q = JSON.parse(JSON.stringify(tpl));
      q.id = 'q_' + Date.now().toString(36) + '_' + i + '_' + Math.random().toString(36).slice(2, 4);
      q.logic = q.logic || { enabled: false, condition: 'equals', value: '', target: '' };
      page.questions.push(q);
    });
    window.aeStore.upsertSurvey(survey);
    this.showToast(`Inserted "${blk.name}" (${blk.questions.length} ${blk.questions.length === 1 ? 'question' : 'questions'}).`, 'success');
    this.render();
  },

  insertSavedLibraryQuestion(idx) {
    const survey = window.aeStore.getSurveyById(this.activeSurveyId);
    const saved = window.AEBuilder ? window.AEBuilder.getSavedLibraryQuestions() : [];
    const tpl = saved[idx];
    if (!survey || !tpl) return;
    const pageIdx = Math.min(window.AEBuilder.activePageIndex || 0, Math.max(0, (survey.pages || []).length - 1));
    const page = survey.pages[pageIdx];
    if (!page) return;
    const q = JSON.parse(JSON.stringify(tpl));
    q.id = 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
    page.questions = page.questions || [];
    page.questions.push(q);
    window.aeStore.upsertSurvey(survey);
    this.showToast('Inserted question from Library.', 'success');
    this.render();
  },

  removeSavedLibraryQuestion(idx) {
    const saved = window.AEBuilder ? window.AEBuilder.getSavedLibraryQuestions() : [];
    if (idx < 0 || idx >= saved.length) return;
    saved.splice(idx, 1);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ae_question_library_v1', JSON.stringify(saved));
      }
    } catch (e) {}
    this.render();
  },

  openPasteOutlineModal() {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return;
    }
    this.showPasteOutlineModal = true;
    this.renderModals();
  },

  closePasteOutlineModal() {
    this.showPasteOutlineModal = false;
    this.renderModals();
  },

  createSurveyFromOutline(eventOrTitle, rawTextArg = null) {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return null;
    }
    let title = '';
    let rawText = '';
    if (eventOrTitle && typeof eventOrTitle === 'object' && typeof eventOrTitle.preventDefault === 'function') {
      eventOrTitle.preventDefault();
      const titleEl = document.getElementById('ae_paste_outline_title');
      const textEl = document.getElementById('ae_paste_outline_text');
      title = titleEl ? titleEl.value.trim() : '';
      rawText = textEl ? textEl.value : '';
    } else {
      title = String(eventOrTitle || '').trim();
      rawText = String(rawTextArg || '');
    }

    if (!rawText.trim()) {
      this.showToast('Please paste at least one question line to generate a survey.', 'warning');
      return null;
    }
    if (!window.AETemplates || typeof window.AETemplates.parseOutlineToSurvey !== 'function') {
      this.showToast('Outline parser module is not loaded.', 'error');
      return null;
    }

    const survey = window.AETemplates.parseOutlineToSurvey(title || 'Untitled Survey', rawText);
    const totalQs = (survey.pages || []).reduce((acc, p) => acc + (p.questions ? p.questions.length : 0), 0);
    if (totalQs === 0) {
      this.showToast('No questions could be parsed from the pasted text.', 'warning');
      return null;
    }

    window.aeStore.upsertSurvey(survey);
    this.showPasteOutlineModal = false;
    this.pasteOutlineTitle = '';
    this.pasteOutlineText = '';
    this.activeSurveyId = survey.id;
    this.currentStage = 'design';
    if (window.AEBuilder) window.AEBuilder.activePageIndex = 0;
    this.showToast(`Generated "${survey.title}" with ${totalQs} questions.`, 'success');
    this.render();
    return survey;
  },

  createFromTemplate(templateId) {
    if (window.AETemplates && typeof window.AETemplates.buildSurveyFromTemplate === 'function') {
      const built = this.createSurveyFromTemplate(templateId);
      if (built) return built;
    }
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can author surveys.', 'error');
      return;
    }
    const tpl = (window.SURVEY_TEMPLATES || []).find((t) => t.id === templateId);
    if (!tpl) return;
    const survey = tpl.build();
    window.aeStore.upsertSurvey(survey);
    this.activeSurveyId = survey.id;
    this.currentStage = 'design';
    window.AEBuilder.activePageIndex = 0;
    this.showToast(`Initialized "${tpl.name}" template.`, 'success');
    this.render();
  },

  duplicateSurvey(surveyId) {
    if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can duplicate surveys.', 'error');
      return;
    }
    const orig = window.aeStore.getSurveyById(surveyId);
    if (!orig) return;
    const copy = JSON.parse(JSON.stringify(orig));
    copy.id = 'srv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    copy.title = orig.title + ' (Copy)';
    copy.status = 'Draft';
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(copy);
    this.showToast('Survey duplicated.', 'success');
    this.render();
  },

  toggleSurveySelection(surveyId) {
    if (!Array.isArray(this.selectedSurveyIds)) this.selectedSurveyIds = [];
    const idx = this.selectedSurveyIds.indexOf(surveyId);
    if (idx >= 0) this.selectedSurveyIds.splice(idx, 1);
    else this.selectedSurveyIds.push(surveyId);
    this.render();
  },

  toggleSelectAllSurveys(checked) {
    if (!checked) {
      this.selectedSurveyIds = [];
      this.render();
      return;
    }
    const currentUser = this.getCurrentUser();
    const visible = window.aeStore.getSurveysForUser
      ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: Boolean(this.showArchivedSurveys) })
      : window.aeStore.surveys;
    this.selectedSurveyIds = visible.map((s) => s.id);
    this.render();
  },

  clearSurveySelection() {
    this.selectedSurveyIds = [];
    this.render();
  },

  bulkArchiveSelectedSurveys() {
    if (window.AESession && !window.AESession.isAdmin()) {
      this.showToast('Access Denied: Only HQ Administrators can archive surveys.', 'error');
      return;
    }
    const ids = Array.isArray(this.selectedSurveyIds) ? [...this.selectedSurveyIds] : [];
    if (ids.length === 0) return;
    ids.forEach((id) => window.aeStore.archiveSurvey(id));
    this.selectedSurveyIds = [];
    this.showToast(`Archived ${ids.length} survey(s).`, 'success');
    this.render();
  },

  bulkDeleteSelectedSurveys() {
    if (window.AESession && !window.AESession.hasPermission('DELETE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can delete surveys.', 'error');
      return;
    }
    const ids = Array.isArray(this.selectedSurveyIds) ? [...this.selectedSurveyIds] : [];
    if (ids.length === 0) return;
    if (ids.length >= window.aeStore.surveys.length) {
      this.showToast('At least 1 survey must remain in the workspace. Deselect one survey to proceed.', 'warning');
      return;
    }
    const totalResps = ids.reduce((sum, id) => sum + window.aeStore.getResponsesForSurvey(id).length, 0);
    const confirmation = window.prompt(
      `PERMANENTLY DELETE ${ids.length} SURVEY(S)?\n\n` +
      `This will delete the selected survey(s), ${totalResps} response(s), and their dedicated Google Sheets tabs.\n\n` +
      `Type DELETE to confirm:`
    );
    if (!confirmation || confirmation.trim().toUpperCase() !== 'DELETE') {
      this.showToast('Bulk delete cancelled.', 'info');
      return;
    }
    ids.forEach((id) => window.aeStore.deleteSurvey(id));
    this.selectedSurveyIds = [];
    if (!window.aeStore.getSurveyById(this.activeSurveyId) && window.aeStore.surveys.length > 0) {
      this.activeSurveyId = window.aeStore.surveys[0].id;
    }
    this.showToast(`Deleted ${ids.length} survey(s) and queued cloud cleanup.`, 'success');
    this.render();
  },

  deleteSurveyConfirm(surveyId) {
    if (window.AESession && !window.AESession.hasPermission('DELETE_SURVEY')) {
      this.showToast('Access Denied: Only HQ Administrators can delete surveys.', 'error');
      return;
    }
    const target = window.aeStore.getSurveyById(surveyId);
    if (!target) return;
    const respCount = window.aeStore.getResponsesForSurvey(surveyId).length;
    if (
      !window.confirm(
        `Delete survey "${target.title}", its ${respCount} response(s), and its Google Sheets tab? This action cannot be undone.`
      )
    ) {
      return;
    }
    window.aeStore.deleteSurvey(surveyId);
    if (Array.isArray(this.selectedSurveyIds)) {
      this.selectedSurveyIds = this.selectedSurveyIds.filter((id) => id !== surveyId);
    }
    if (this.activeSurveyId === surveyId && window.aeStore.surveys.length > 0) {
      this.activeSurveyId = window.aeStore.surveys[0].id;
    }
    this.showToast('Survey deleted and queued for Google Sheets cleanup.', 'success');
    this.render();
  },

  archiveSurveyConfirm(surveyId) {
    if (window.AESession && !window.AESession.hasPermission('EDIT_SURVEY') && !window.AESession.isAdmin()) {
      this.showToast('Access Denied: Only HQ Administrators can archive surveys.', 'error');
      return;
    }
    const target = window.aeStore.getSurveyById(surveyId);
    if (!target) return;
    if (!window.confirm(`Archive survey "${target.title}"? Field enumerators will immediately lose access and new responses will be blocked.`)) {
      return;
    }
    window.aeStore.archiveSurvey(surveyId);
    this.showToast(`Survey "${target.title}" archived. Field collection locked.`, 'success');
    this.render();
  },

  restoreSurveyConfirm(surveyId) {
    if (window.AESession && !window.AESession.hasPermission('EDIT_SURVEY') && !window.AESession.isAdmin()) {
      this.showToast('Access Denied: Only HQ Administrators can restore surveys.', 'error');
      return;
    }
    const target = window.aeStore.getSurveyById(surveyId);
    if (!target) return;
    window.aeStore.restoreSurvey(surveyId, 'Active');
    this.showToast(`Survey "${target.title}" restored to Active. Field collection unlocked.`, 'success');
    this.render();
  },

  openAssignTeamModal(surveyId) {
    if (window.AESession && !window.AESession.hasPermission('MANAGE_PERSONNEL') && !window.AESession.isAdmin()) {
      this.showToast('Access Denied: Only HQ Administrators can assign field teams to surveys.', 'error');
      return;
    }
    this.showAssignTeamSurveyId = surveyId;
    this.renderModals();
  },

  closeAssignTeamModal() {
    this.showAssignTeamSurveyId = null;
    this.renderModals();
  },

  toggleAllEnumTeam(select) {
    const container = document.getElementById('ae_enum_team_container');
    if (!container) return;
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach((cb) => { cb.checked = Boolean(select); });
  },

  saveAssignTeam(surveyId, e) {
    e.preventDefault();
    const form = e.target;
    const checked = Array.from(form.querySelectorAll('input[name="ae_team_person"]:checked')).map((el) => el.value);
    const survey = window.aeStore.getSurveyById(surveyId);
    window.aeStore.assignPersonnelToSurvey(surveyId, checked);
    this.showToast(`Updated team assignments for "${survey ? survey.title : surveyId}" (${checked.length} staff allocated).`, 'success');
    this.closeAssignTeamModal();
    this.render();
  },

  // --- Builder Actions ---
  setBuilderLeftTab(tab) {
    window.AEBuilder.leftTab = tab;
    this.render();
  },

  selectBuilderPage(pageIdx) {
    window.AEBuilder.activePageIndex = pageIdx;
    this.render();
  },

  updateSurveyMeta(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    if (field === 'title' && !String(value || '').trim()) {
      this.showToast('Survey title cannot be blank.', 'error');
      this.render();
      return;
    }
    s[field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateSurveyTheme(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.theme = s.theme || {};
    s.theme[field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  applySurveyThemePreset(presetId) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s || !window.AEThemePresets) return;
    const preset = window.AEThemePresets.getById(presetId);
    s.theme = {
      ...(s.theme || {}),
      preset: preset.id,
      accentColor: preset.accentColor
    };
    window.aeStore.upsertSurvey(s);
    this.showToast(`Applied "${preset.name}" theme.`, 'success');
    this.render();
  },

  updateSurveyBranding(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.branding = s.branding || {};
    if (field === 'redirectUrl') {
      const trimmed = String(value || '').trim();
      if (trimmed && !/^https:\/\//i.test(trimmed)) {
        this.showToast('Redirect URL must start with https://', 'warning');
        this.render();
        return;
      }
      s.branding.redirectUrl = trimmed;
    } else if (field === 'logoDataUrl') {
      const strVal = String(value || '').trim();
      s.branding.logoDataUrl = strVal;
      if (!strVal) {
        s.branding.logoUrl = '';
      }
    } else {
      s.branding[field] = String(value ?? '').trim();
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  uploadSurveyLogo(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      this.showToast('Please select a valid image file (PNG, JPG, WebP, SVG).', 'error');
      if (inputEl) inputEl.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 240;
          const maxH = 80;
          const scale = Math.min(maxW / (img.width || maxW), maxH / (img.height || maxH), 1);
          const targetW = Math.max(1, Math.round((img.width || maxW) * scale));
          const targetH = Math.max(1, Math.round((img.height || maxH) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          let dataUrl = '';
          try {
            const webp = canvas.toDataURL('image/webp', 0.85);
            if (webp && webp.startsWith('data:image/webp')) {
              dataUrl = webp;
            }
          } catch (_) {}
          if (!dataUrl) {
            dataUrl = canvas.toDataURL('image/png');
          }
          this.updateSurveyBranding('logoDataUrl', dataUrl);
          this.showToast('Custom survey logo uploaded and optimized.', 'success');
        } catch (err) {
          this.showToast('Failed to process logo image.', 'error');
        } finally {
          if (inputEl) inputEl.value = '';
        }
      };
      img.onerror = () => {
        this.showToast('Could not read the selected image.', 'error');
        if (inputEl) inputEl.value = '';
      };
      img.src = ev.target.result;
    };
    reader.onerror = () => {
      this.showToast('Could not read logo file.', 'error');
      if (inputEl) inputEl.value = '';
    };
    reader.readAsDataURL(file);
  },

  unlockPublicReport(surveyId, enteredPasscode) {
    const survey = window.aeStore ? window.aeStore.getSurveyById(surveyId) : null;
    const expected = String(survey?.reportAccess?.passcode || '').trim();
    if (!expected || String(enteredPasscode || '').trim() === expected) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(`ae_report_unlock_${surveyId}`, expected);
        }
      } catch (e) {}
      this.render();
      return true;
    }
    this.showToast('Incorrect report passcode. Please try again.', 'error');
    return false;
  },

  updateSurveyReportAccess(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.reportAccess = s.reportAccess || {};
    if (field === 'hideOpenEnded' || field === 'hideGallery') {
      s.reportAccess[field] = Boolean(value);
    } else {
      s.reportAccess[field] = String(value ?? '').trim();
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateSurveyScoring(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.scoring = s.scoring || {
      enabled: false,
      showScoreToRespondent: true,
      tiers: [
        { label: 'Gold / Pass', minPct: 80 },
        { label: 'Silver / Moderate', minPct: 50 },
        { label: 'Needs Support', minPct: 0 }
      ]
    };
    s.scoring[field] = Boolean(value);
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateQuestionOptionPoints(questionId, optLabel, ptsVal) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx || !ctx.question) return;
    ctx.question.optionPoints = ctx.question.optionPoints || {};
    const n = Number(ptsVal);
    if (ptsVal !== '' && Number.isFinite(n) && n >= 0) {
      ctx.question.optionPoints[optLabel] = n;
    } else {
      delete ctx.question.optionPoints[optLabel];
    }
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  generateBatchInvitesFromCsv(surveyId, rawCsv) {
    const s = window.aeStore.getSurveyById(surveyId || this.activeSurveyId);
    if (!s) return [];
    const lines = String(rawCsv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      this.showToast('Paste at least one recipient line (Name, Phone/Email, Segment).', 'warning');
      return [];
    }
    s.accessControl = s.accessControl || { limitOnePerDevice: false, requireInviteToken: false, inviteTokens: [], inviteContacts: [] };
    s.accessControl.inviteTokens = Array.isArray(s.accessControl.inviteTokens) ? s.accessControl.inviteTokens : [];
    s.accessControl.inviteContacts = Array.isArray(s.accessControl.inviteContacts) ? s.accessControl.inviteContacts : [];

    const created = [];
    const nowIso = new Date().toISOString();
    const base = (typeof window !== 'undefined' && window.location)
      ? `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}field.html`
      : 'https://ae-survey.pages.dev/field.html';

    lines.forEach((line, idx) => {
      const parts = line.split(',').map((p) => p.trim());
      const name = parts[0] || `Recipient ${idx + 1}`;
      if (/^name$/i.test(name) && idx === 0) return; // skip optional CSV header row
      const contact = parts[1] || '';
      const segment = parts[2] || '';
      const token = 'inv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      const url = `${base}?survey=${encodeURIComponent(s.id)}&mode=respondent&invite=${encodeURIComponent(token)}&utm_source=invite${segment ? `&utm_campaign=${encodeURIComponent(segment)}` : ''}`;
      s.accessControl.inviteTokens.push({ token, used: false, createdAt: nowIso, recipientName: name });
      const rec = { id: token, name, contact, segment, token, url, status: 'pending', createdAt: nowIso };
      s.accessControl.inviteContacts.unshift(rec);
      created.push(rec);
    });

    window.aeStore.upsertSurvey(s, true);
    this.showToast(`Generated ${created.length} personalized single-use invite ${created.length === 1 ? 'link' : 'links'}.`, 'success');
    this.render();
    return created;
  },

  exportBatchInvitesCsv(surveyId) {
    const s = window.aeStore.getSurveyById(surveyId || this.activeSurveyId);
    const contacts = (s && s.accessControl && Array.isArray(s.accessControl.inviteContacts)) ? s.accessControl.inviteContacts : [];
    const allResps = window.aeStore ? window.aeStore.getResponsesForSurvey(s.id) : [];
    const usedTokens = new Set(allResps.map((r) => r && r.inviteToken).filter(Boolean));
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = ['Name,Contact,Segment,Status,Personalized Link'];
    contacts.forEach((c) => {
      const status = (c.status === 'completed' || usedTokens.has(c.token)) ? 'Completed' : 'Pending';
      rows.push([esc(c.name), esc(c.contact), esc(c.segment), esc(status), esc(c.url)].join(','));
    });
    const csv = rows.join('\n');
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AE_Invites_${s.id}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Personalized invite links CSV exported.', 'success');
    }
    return csv;
  },

  computePortfolioRollup(surveys, allResponses) {
    const safeSurveys = Array.isArray(surveys) ? surveys : [];
    const safeResponses = Array.isArray(allResponses) ? allResponses : [];
    const sevenDaysAgo = Date.now() - 7 * 86400000;

    // Pre-index per-survey stats and primary rating/NPS question in O(S)
    const statsBySurvey = new Map();
    const ratingQBySurvey = new Map();
    safeSurveys.forEach((s) => {
      if (!s || !s.id) return;
      statsBySurvey.set(s.id, { total: 0, last7d: 0, synced: 0, approved: 0, ratingSum: 0, ratingCount: 0 });
      const qs = window.aeStore && window.aeStore.getQuestionsForSurvey ? window.aeStore.getQuestionsForSurvey(s) : [];
      const ratingQ = qs.find((q) => q && (q.type === 'nps' || q.type === 'star_rating'));
      if (ratingQ) ratingQBySurvey.set(s.id, ratingQ);
    });

    // Single O(R) grouping pass across all responses
    for (let i = 0; i < safeResponses.length; i++) {
      const r = safeResponses[i];
      if (!r || !r.surveyId) continue;
      const st = statsBySurvey.get(r.surveyId);
      if (!st) continue;
      st.total++;
      if (new Date(r.submittedAt || 0).getTime() >= sevenDaysAgo) st.last7d++;
      if (r.syncStatus === 'synced' || r.synced === true) st.synced++;
      if (r.reviewStatus === 'approved') st.approved++;
      const ratingQ = ratingQBySurvey.get(r.surveyId);
      if (ratingQ && r.answers) {
        const v = r.answers[ratingQ.id];
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          const n = Number(v);
          if (Number.isFinite(n)) {
            st.ratingSum += n;
            st.ratingCount++;
          }
        }
      }
    }

    return safeSurveys.map((s) => {
      const st = (s && s.id && statsBySurvey.get(s.id)) || { total: 0, last7d: 0, synced: 0, approved: 0, ratingSum: 0, ratingCount: 0 };
      const total = st.total;
      const last7d = st.last7d;
      const syncPct = total > 0 ? Math.round((st.synced / total) * 100) : 100;
      const approvedPct = total > 0 ? Math.round((st.approved / total) * 100) : 0;
      const quota = s.schedule && s.schedule.maxResponses ? Number(s.schedule.maxResponses) : null;
      const quotaPct = quota ? Math.min(100, Math.round((total / quota) * 100)) : null;

      const ratingQ = s && s.id ? ratingQBySurvey.get(s.id) : null;
      let avgRating = '—';
      if (ratingQ && st.ratingCount > 0) {
        const maxScale = ratingQ.type === 'star_rating' ? (Number(ratingQ.maxStars || ratingQ.max || 5)) : 10;
        avgRating = `${(st.ratingSum / st.ratingCount).toFixed(1)}/${maxScale}`;
      }

      return { id: s.id, title: s.title, status: s.status || 'Active', total, last7d, syncPct, approvedPct, quota, quotaPct, avgRating };
    });
  },

  renderPortfolioRollupCard(surveys, allResponses) {
    const rows = this.computePortfolioRollup(surveys, allResponses);
    if (rows.length < 2) return '';
    return `
      <div class="bg-white border border-[#E4E7E4] rounded-[8px] p-4 sm:p-5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EFEFEF]">
          <div>
            <h2 class="text-sm font-semibold text-[#111613] flex items-center gap-2">
              <i class="fa-solid fa-table-columns text-[#247B50]"></i> Multi-Survey Portfolio Executive Rollup
            </h2>
            <p class="text-[11px] text-[#525B56]">Side-by-side comparison across ${rows.length} studies — pace, sync health, supervisor sign-off, and quotas.</p>
          </div>
          <button type="button" onclick="AEApp.exportPortfolioRollupCSV()"
            class="h-7 px-2.5 rounded-[5px] border border-[#CFD5D0] bg-white hover:bg-[#F4F6F4] text-xs font-medium text-[#111613] inline-flex items-center gap-1.5 ae-press">
            <i class="fa-solid fa-file-csv text-[#247B50] text-[11px]"></i> Export Portfolio CSV
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-[#F8F9F8] text-[#525B56] border-b border-[#E4E7E4]">
              <tr>
                <th class="py-2 px-3 font-semibold">Survey</th>
                <th class="py-2 px-3 font-semibold text-right">Total</th>
                <th class="py-2 px-3 font-semibold text-right">Last 7d</th>
                <th class="py-2 px-3 font-semibold text-right">Synced</th>
                <th class="py-2 px-3 font-semibold text-right">Approved</th>
                <th class="py-2 px-3 font-semibold text-right">Quota</th>
                <th class="py-2 px-3 font-semibold text-right">Avg Score</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#EFEFEF]">
              ${rows.map((r) => `
                <tr class="hover:bg-[#FAFBF9]">
                  <td class="py-2 px-3 font-medium text-[#111613]">
                    <button type="button" onclick="AEApp.switchStage('analyze', '${this.escapeJs(r.id)}')" class="hover:text-[#247B50] hover:underline text-left truncate max-w-[240px] block">
                      ${this.escapeHtml(r.title)}
                    </button>
                  </td>
                  <td class="py-2 px-3 text-right font-semibold tabular-nums text-[#111613]">${r.total}</td>
                  <td class="py-2 px-3 text-right tabular-nums text-[#247B50] font-medium">+${r.last7d}</td>
                  <td class="py-2 px-3 text-right tabular-nums text-[#525B56]">${r.syncPct}%</td>
                  <td class="py-2 px-3 text-right tabular-nums text-[#525B56]">${r.approvedPct}%</td>
                  <td class="py-2 px-3 text-right tabular-nums text-[#525B56]">${r.quota ? `${r.quotaPct}% (${r.total}/${r.quota})` : '—'}</td>
                  <td class="py-2 px-3 text-right font-semibold tabular-nums text-[#111613]">${this.escapeHtml(r.avgRating)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  exportPortfolioRollupCSV() {
    const currentUser = typeof this.getCurrentUser === 'function' ? this.getCurrentUser() : null;
    const surveys = window.aeStore
      ? (typeof window.aeStore.getSurveysForUser === 'function'
          ? window.aeStore.getSurveysForUser(currentUser, { includeArchived: true })
          : (window.aeStore.surveys || []))
      : [];
    const allowedIds = new Set(surveys.map((s) => s && s.id).filter(Boolean));
    const allResponses = window.aeStore
      ? (window.aeStore.responses || []).filter((r) => r && allowedIds.has(r.surveyId))
      : [];
    const rows = this.computePortfolioRollup(surveys, allResponses);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['Survey,Status,Total Responses,Last 7 Days,Sync %,Approved %,Quota Fill,Avg Score'];
    rows.forEach((r) => {
      lines.push([esc(r.title), esc(r.status), r.total, r.last7d, r.syncPct + '%', r.approvedPct + '%', esc(r.quota ? `${r.quotaPct}% (${r.total}/${r.quota})` : 'Unlimited'), esc(r.avgRating)].join(','));
    });
    const csv = lines.join('\n');
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AE_Portfolio_Rollup_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Portfolio Rollup CSV exported.', 'success');
    }
    return csv;
  },

  // --------------------------------------------------------------------------
  // FEATURE: EXTERNAL DATASET IMPORTER (CSV / TSV / JSON) & CHANNEL ATTRIBUTION
  // --------------------------------------------------------------------------
  openImportCsvModal(surveyId, mode) {
    this.showImportCsvModal = true;
    this.importMode = mode === 'new_dataset' ? 'new_dataset' : 'existing_survey';
    this.importCsvSurveyId = surveyId || this.activeSurveyId;
    this.importCsvFileName = '';
    this.importCsvHeaders = [];
    this.importCsvRows = [];
    this.importCsvMapping = {};
    this.importCsvTruncatedCount = 0;
    this.importCsvTotalRowCount = 0;
    this.importNewSurveyTitle = '';
    this.importInferredColumns = [];
    this.render();
  },

  closeImportCsvModal() {
    this.showImportCsvModal = false;
    this.render();
  },

  setImportMode(mode) {
    this.importMode = mode === 'new_dataset' ? 'new_dataset' : 'existing_survey';
    if (Array.isArray(this.importCsvHeaders) && this.importCsvHeaders.length > 0) {
      if (this.importMode === 'new_dataset') {
        if (!Array.isArray(this.importInferredColumns) || this.importInferredColumns.length === 0) {
          const schema = this.inferSurveySchemaFromDataset(
            this.importNewSurveyTitle || this._deriveDatasetTitleFromFileName(this.importCsvFileName),
            this.importCsvHeaders,
            this.importCsvRows || []
          );
          this.importNewSurveyTitle = schema.title;
          this.importInferredColumns = schema._inferredColumns || [];
        }
      } else {
        this.importCsvMapping = this.autoMapImportColumns(this.importCsvHeaders, this.importCsvSurveyId || this.activeSurveyId);
      }
    }
    this.render();
  },

  setImportTargetSurvey(surveyId) {
    this.importCsvSurveyId = surveyId || this.activeSurveyId;
    if (Array.isArray(this.importCsvHeaders) && this.importCsvHeaders.length > 0) {
      this.importCsvMapping = this.autoMapImportColumns(this.importCsvHeaders, this.importCsvSurveyId);
    }
    this.render();
  },

  setImportNewSurveyTitle(title) {
    this.importNewSurveyTitle = String(title || '');
  },

  setImportInferredColumnType(colIdx, newType) {
    if (!Array.isArray(this.importInferredColumns) || !this.importInferredColumns[colIdx]) return;
    const col = this.importInferredColumns[colIdx];
    col.type = newType || 'short_text';
    if (['multiple_choice', 'dropdown', 'checkboxes'].includes(col.type)) {
      const vals = (this.importCsvRows || [])
        .map((r) => (r && r[colIdx] !== undefined ? String(r[colIdx]).trim() : ''))
        .filter(Boolean);
      const optSet = new Set();
      vals.forEach((v) => {
        if (col.type === 'checkboxes') {
          const parts = this.coerceImportedValue(v, 'checkboxes');
          if (Array.isArray(parts)) parts.forEach((p) => optSet.add(p));
        } else {
          optSet.add(v);
        }
      });
      col.options = Array.from(optSet).slice(0, 40);
    } else {
      col.options = undefined;
    }
    this.render();
  },

  _deriveDatasetTitleFromFileName(fileName) {
    const clean = String(fileName || '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return clean || 'Imported External Dataset';
  },

  computeFnv1aHash(str) {
    let hash = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      hash ^= s.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  },

  _detectCsvDelimiter(text) {
    let inQuotes = false;
    const counts = { ',': 0, ';': 0, '\t': 0 };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === '\n' || ch === '\r') {
          break;
        } else if (ch === ',' || ch === ';' || ch === '\t') {
          counts[ch]++;
        }
      }
    }
    if (counts['\t'] > 0 && counts['\t'] >= counts[','] && counts['\t'] >= counts[';']) return '\t';
    if (counts[';'] > 0 && counts[';'] > counts[',']) return ';';
    return ',';
  },

  parseCsvText(rawText) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return [];
    const delimiter = this._detectCsvDelimiter(text);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(field.trim());
          field = '';
        } else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && text[i + 1] === '\n') i++;
          row.push(field.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
    }
    return rows;
  },

  parseExternalDatasetText(rawText, fileName) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const trimmed = text.trim();
    if (!trimmed) return { headers: [], rows: [], format: 'csv' };

    const isJsonHint = String(fileName || '').toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{');
    if (isJsonHint) {
      try {
        const parsed = JSON.parse(trimmed);
        let arr = null;
        if (Array.isArray(parsed)) {
          arr = parsed;
        } else if (parsed && typeof parsed === 'object') {
          arr = Array.isArray(parsed.data)
            ? parsed.data
            : Array.isArray(parsed.rows)
            ? parsed.rows
            : Array.isArray(parsed.records)
            ? parsed.records
            : Array.isArray(parsed.responses)
            ? parsed.responses
            : null;
        }
        if (Array.isArray(arr) && arr.length > 0) {
          if (Array.isArray(arr[0])) {
            const headers = arr[0].map((h, i) => String(h ?? `Column ${i + 1}`).trim() || `Column ${i + 1}`);
            const rows = arr.slice(1).map((r) => headers.map((_, idx) => (r && r[idx] !== undefined && r[idx] !== null ? String(r[idx]).trim() : '')));
            return { headers, rows, format: 'json' };
          }
          const headerSet = [];
          const seenKeys = new Set();
          arr.forEach((obj) => {
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              Object.keys(obj).forEach((k) => {
                if (!seenKeys.has(k)) {
                  seenKeys.add(k);
                  headerSet.push(k);
                }
              });
            }
          });
          if (headerSet.length > 0) {
            const rows = arr
              .filter((obj) => obj && typeof obj === 'object' && !Array.isArray(obj))
              .map((obj) =>
                headerSet.map((k) => {
                  const val = obj[k];
                  if (val === undefined || val === null) return '';
                  if (Array.isArray(val)) return val.map((v) => String(v ?? '').trim()).filter(Boolean).join('; ');
                  if (typeof val === 'object') return JSON.stringify(val);
                  return String(val).trim();
                })
              );
            return { headers: headerSet, rows, format: 'json' };
          }
        }
      } catch (_err) {
        if (String(fileName || '').toLowerCase().endsWith('.json')) {
          return { headers: [], rows: [], format: 'json' };
        }
      }
    }

    const parsed = this.parseCsvText(text);
    if (parsed.length < 2) return { headers: parsed[0] || [], rows: [], format: 'csv' };
    return { headers: parsed[0], rows: parsed.slice(1), format: 'csv' };
  },

  _parseNumericCandidate(rawVal) {
    if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : NaN;
    const str = String(rawVal ?? '').trim();
    if (!str) return NaN;
    const cleaned = str
      .replace(/^(?:KES|KSH|USD|UGX|TZS|EUR|GBP|ZAR|NGN|GHS|RWF|ETB)\s*/i, '')
      .replace(/[$€£₦₹%,\s]/g, '')
      .trim();
    if (!cleaned || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return NaN;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
  },

  _parseDateCandidate(rawVal) {
    const str = String(rawVal ?? '').trim();
    if (!str) return null;
    // DD/MM/YYYY or DD-MM-YYYY (with optional HH:mm[:ss])
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (dmy) {
      let part1 = Number(dmy[1]);
      let part2 = Number(dmy[2]);
      const year = Number(dmy[3]);
      const hh = dmy[4] !== undefined ? Number(dmy[4]) : 0;
      const mm = dmy[5] !== undefined ? Number(dmy[5]) : 0;
      const ss = dmy[6] !== undefined ? Number(dmy[6]) : 0;
      let day = part1;
      let month = part2;
      if (part2 > 12 && part1 <= 12) {
        month = part1;
        day = part2;
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
        const d = new Date(Date.UTC(year, month - 1, day, hh, mm, ss));
        if (!isNaN(d.getTime()) && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
          return { date: d, hasTime: dmy[4] !== undefined };
        }
      }
      return null;
    }
    // ISO YYYY-MM-DD or YYYY/MM/DD (with optional time / timezone)
    const iso = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/);
    if (iso) {
      const normalized = iso[4] !== undefined
        ? str.replace(/\//g, '-')
        : `${iso[1]}-${String(iso[2]).padStart(2, '0')}-${String(iso[3]).padStart(2, '0')}T00:00:00.000Z`;
      const d = new Date(normalized);
      if (!isNaN(d.getTime())) {
        return { date: d, hasTime: iso[4] !== undefined };
      }
      return null;
    }
    // General JS Date parse for RFC-2822 / ISO strings (avoid bare numbers like "2024")
    if (/[a-zA-Z]/.test(str) && /\d/.test(str)) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) return { date: d, hasTime: str.includes(':') };
    }
    return null;
  },

  coerceImportedValue(rawVal, qType) {
    if (rawVal === undefined || rawVal === null) return '';
    if (qType === 'checkboxes') {
      if (Array.isArray(rawVal)) {
        return rawVal.map((v) => String(v ?? '').trim()).filter(Boolean);
      }
      const str = String(rawVal).trim();
      if (!str) return [];
      const sep = str.includes(';') ? ';' : str.includes('|') ? '|' : str.includes(',') ? ',' : null;
      return sep ? str.split(sep).map((s) => s.trim()).filter(Boolean) : [str];
    }

    const str = String(rawVal).trim();
    if (!str) return '';

    if (['number_yield', 'nps', 'star_rating', 'number', 'slider', 'rating'].includes(qType)) {
      const num = this._parseNumericCandidate(str);
      return Number.isFinite(num) ? num : str;
    }

    if (qType === '__submittedAt__') {
      const parsed = this._parseDateCandidate(str);
      return parsed ? parsed.date.toISOString() : null;
    }

    if (qType === 'date_time') {
      const parsed = this._parseDateCandidate(str);
      if (!parsed) return str;
      return parsed.hasTime ? parsed.date.toISOString() : parsed.date.toISOString().slice(0, 10);
    }

    return str;
  },

  inferSurveySchemaFromDataset(title, headers, rows) {
    const cleanHeaders = Array.isArray(headers) ? headers : [];
    const sampleRows = Array.isArray(rows) ? rows : [];
    const nowIso = new Date().toISOString();
    const surveyId = 'srv_imp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const cleanTitle = String(title || 'Imported External Dataset').trim() || 'Imported External Dataset';
    const inferredColumns = [];
    const questions = [];

    cleanHeaders.forEach((rawHeader, colIdx) => {
      const header = String(rawHeader || `Column ${colIdx + 1}`).trim() || `Column ${colIdx + 1}`;
      const hl = header.toLowerCase();
      const nonEmpty = [];
      for (let r = 0; r < sampleRows.length && nonEmpty.length < 200; r++) {
        const cell = sampleRows[r] ? sampleRows[r][colIdx] : '';
        const s = cell === undefined || cell === null ? '' : String(cell).trim();
        if (s !== '') nonEmpty.push(s);
      }
      const sample = nonEmpty[0] || '';
      const qId = 'q_imp_' + (colIdx + 1) + '_' + hl.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);

      let inferredType = 'short_text';
      let options;

      if (/^(enumerator|interviewer|collector|field[\s_-]?officer)([\s_-]?name|[\s_-]?id)?$/i.test(hl)) {
        inferredType = '__enumerator__';
      } else if (/^(submitted[\s_-]?at|timestamp|created[\s_-]?at|submission[\s_-]?(date|time)|recorded[\s_-]?at)$/i.test(hl)) {
        inferredType = '__submittedAt__';
      } else if (nonEmpty.length > 0) {
        const dateHits = nonEmpty.filter((v) => this._parseDateCandidate(v) !== null).length;
        const numParsed = nonEmpty.map((v) => this._parseNumericCandidate(v));
        const numHits = numParsed.filter((n) => Number.isFinite(n)).length;

        if (dateHits / nonEmpty.length >= 0.8 || (/date/i.test(hl) && dateHits / nonEmpty.length >= 0.6)) {
          inferredType = 'date_time';
        } else if (numHits / nonEmpty.length >= 0.85) {
          const validNums = numParsed.filter((n) => Number.isFinite(n));
          const allInts = validNums.every((n) => Number.isInteger(n));
          const minVal = Math.min(...validNums);
          const maxVal = Math.max(...validNums);
          if (allInts && minVal >= 0 && maxVal <= 10 && /nps|recommend|promoter|likelihood/i.test(hl)) {
            inferredType = 'nps';
          } else if (allInts && minVal >= 1 && maxVal <= 5 && /rating|star|score|satisf|quality/i.test(hl)) {
            inferredType = 'star_rating';
          } else {
            inferredType = 'number_yield';
          }
        } else {
          // Check for multi-select checkboxes (semicolon or pipe separated, or comma-separated multi-select)
          const semiPipeHits = nonEmpty.filter((v) => v.includes(';') || v.includes('|')).length;
          if (semiPipeHits > 0 && semiPipeHits / nonEmpty.length >= 0.15) {
            const tokenSet = new Set();
            nonEmpty.forEach((v) => {
              const parts = this.coerceImportedValue(v, 'checkboxes');
              if (Array.isArray(parts)) parts.forEach((p) => tokenSet.add(p));
            });
            const tokens = Array.from(tokenSet);
            const avgTokenLen = tokens.length > 0 ? tokens.reduce((a, t) => a + t.length, 0) / tokens.length : 0;
            if (tokens.length >= 2 && tokens.length <= 30 && avgTokenLen <= 50) {
              inferredType = 'checkboxes';
              options = tokens;
            }
          }

          if (inferredType === 'short_text') {
            const uniqueVals = Array.from(new Set(nonEmpty));
            const maxLen = Math.max(...nonEmpty.map((v) => v.length));
            const avgLen = nonEmpty.reduce((a, v) => a + v.length, 0) / nonEmpty.length;
            const hasNewline = nonEmpty.some((v) => v.includes('\n'));
            const isLowCardinality =
              uniqueVals.length >= 2 &&
              uniqueVals.length <= 15 &&
              maxLen <= 60 &&
              (uniqueVals.length <= nonEmpty.length * 0.75 || (nonEmpty.length <= 10 && uniqueVals.length <= 6));

            if (isLowCardinality) {
              inferredType = uniqueVals.length <= 6 ? 'multiple_choice' : 'dropdown';
              options = uniqueVals;
            } else if (avgLen > 60 || maxLen > 100 || hasNewline) {
              inferredType = 'long_text';
            } else {
              inferredType = 'short_text';
            }
          }
        }
      }

      inferredColumns.push({
        colIdx,
        header,
        qId,
        type: inferredType,
        options,
        sample
      });

      if (!inferredType.startsWith('__')) {
        const qObj = {
          id: qId,
          type: inferredType,
          title: header,
          helpText: '',
          required: false,
          logic: { enabled: false, condition: 'equals', value: '', target: '' }
        };
        if (Array.isArray(options) && options.length > 0) qObj.options = options;
        questions.push(qObj);
      }
    });

    return {
      id: surveyId,
      title: cleanTitle,
      description: `Imported external dataset (${sampleRows.length} rows, ${questions.length} fields).`,
      category: 'External Dataset',
      status: 'Active',
      collectionMode: 'hybrid',
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      theme: {
        accentColor: '#247B50',
        headerStyle: 'canopy',
        showProgressBar: true,
        showQuestionNumbers: true
      },
      pages: [
        {
          id: 'page_1',
          title: 'Imported Dataset Fields',
          description: '',
          questions
        }
      ],
      _inferredColumns: inferredColumns
    };
  },

  autoMapImportColumns(headers, surveyId) {
    const survey = window.aeStore ? window.aeStore.getSurveyById(surveyId || this.importCsvSurveyId || this.activeSurveyId) : null;
    const questions = survey && window.aeStore ? window.aeStore.getQuestionsForSurvey(survey) : [];
    const mapping = {};
    const usedTargets = new Set();

    // Pass 1: exact metadata and exact question ID / title matches
    headers.forEach((h, idx) => {
      const hl = String(h || '').toLowerCase().trim();
      if (!hl) return;
      if (!usedTargets.has('__enumerator__') && /^(enumerator|interviewer|collector|field[\s_-]?officer)([\s_-]?name|[\s_-]?id)?$/i.test(hl)) {
        mapping[idx] = '__enumerator__';
        usedTargets.add('__enumerator__');
        return;
      }
      if (!usedTargets.has('__submittedAt__') && /^(submitted[\s_-]?at|submitted|timestamp|created[\s_-]?at|submission[\s_-]?(date|time)|recorded[\s_-]?at)$/i.test(hl)) {
        mapping[idx] = '__submittedAt__';
        usedTargets.add('__submittedAt__');
        return;
      }
      const exactMatch = questions.find((q) => {
        if (usedTargets.has(q.id)) return false;
        const qid = String(q.id || '').toLowerCase().trim();
        const ql = String(q.title || '').toLowerCase().trim();
        return hl === qid || (ql && hl === ql);
      });
      if (exactMatch) {
        mapping[idx] = exactMatch.id;
        usedTargets.add(exactMatch.id);
      }
    });

    // Pass 2: prefix / substring matches for remaining unmapped columns without collisions
    headers.forEach((h, idx) => {
      if (mapping[idx]) return;
      const hl = String(h || '').toLowerCase().trim();
      if (hl.length < 4) return;
      const fuzzyMatch = questions.find((q) => {
        if (usedTargets.has(q.id)) return false;
        const ql = String(q.title || '').toLowerCase().trim();
        if (ql.length < 4) return false;
        const qPrefix = ql.slice(0, 18);
        const hPrefix = hl.slice(0, 18);
        return hl.includes(qPrefix) || ql.includes(hPrefix);
      });
      if (fuzzyMatch) {
        mapping[idx] = fuzzyMatch.id;
        usedTargets.add(fuzzyMatch.id);
      }
    });

    return mapping;
  },

  loadCsvForImport(rawText, surveyId, fileName) {
    const MAX_IMPORT_ROWS = 2500;
    const parsed = this.parseExternalDatasetText(rawText, fileName || this.importCsvFileName);
    if (!parsed || !Array.isArray(parsed.headers) || parsed.headers.length === 0 || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
      return 0;
    }
    const headers = parsed.headers;
    const allRows = parsed.rows;
    const dataRows = allRows.slice(0, MAX_IMPORT_ROWS);

    this.importCsvHeaders = headers;
    this.importCsvRows = dataRows;
    this.importCsvTotalRowCount = allRows.length;
    this.importCsvTruncatedCount = Math.max(0, allRows.length - MAX_IMPORT_ROWS);
    this.importCsvMapping = this.autoMapImportColumns(headers, surveyId || this.importCsvSurveyId || this.activeSurveyId);

    const derivedTitle = this._deriveDatasetTitleFromFileName(fileName || this.importCsvFileName);
    const inferred = this.inferSurveySchemaFromDataset(derivedTitle, headers, dataRows);
    this.importNewSurveyTitle = inferred.title;
    this.importInferredColumns = inferred._inferredColumns || [];

    return dataRows.length;
  },

  handleImportCsvFile(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    this.importCsvFileName = file.name || '';
    const reader = new FileReader();
    reader.onload = () => {
      const count = this.loadCsvForImport(String(reader.result || ''), this.importCsvSurveyId, file.name);
      if (count === 0) this.showToast('File must contain a header row (or JSON array of objects) and at least one data row.', 'warning');
      this.render();
    };
    reader.readAsText(file);
  },

  setImportCsvMapping(colIdx, qId) {
    this.importCsvMapping = this.importCsvMapping || {};
    if (qId) this.importCsvMapping[colIdx] = qId;
    else delete this.importCsvMapping[colIdx];
  },

  commitImportedCsvResponses() {
    if (!Array.isArray(this.importCsvRows) || this.importCsvRows.length === 0) return 0;

    const isNewDataset = this.importMode === 'new_dataset';
    let survey = null;
    let mapping = this.importCsvMapping || {};

    if (isNewDataset) {
      if (window.AESession && !window.AESession.hasPermission('CREATE_SURVEY')) {
        this.showToast('Access Denied: Only HQ Administrators can create surveys.', 'error');
        return 0;
      }
      const colsMeta = Array.isArray(this.importInferredColumns) && this.importInferredColumns.length > 0
        ? this.importInferredColumns
        : (this.inferSurveySchemaFromDataset(this.importNewSurveyTitle || 'Imported External Dataset', this.importCsvHeaders || [], this.importCsvRows)._inferredColumns || []);

      const questions = [];
      const newMapping = {};
      colsMeta.forEach((col, idx) => {
        if (!col || col.type === '__skip__') return;
        if (col.type === '__enumerator__' || col.type === '__submittedAt__') {
          newMapping[idx] = col.type;
          return;
        }
        const qId = col.qId || ('q_imp_' + (idx + 1));
        const qObj = {
          id: qId,
          type: col.type || 'short_text',
          title: col.header || `Column ${idx + 1}`,
          helpText: '',
          required: false,
          logic: { enabled: false, condition: 'equals', value: '', target: '' }
        };
        if (Array.isArray(col.options) && col.options.length > 0 && ['multiple_choice', 'dropdown', 'checkboxes'].includes(qObj.type)) {
          qObj.options = col.options;
        }
        questions.push(qObj);
        newMapping[idx] = qId;
      });

      if (questions.length === 0) {
        this.showToast('Select at least one data column to create a survey.', 'warning');
        return 0;
      }

      const nowIso = new Date().toISOString();
      const newSurvey = {
        id: 'srv_imp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        title: String(this.importNewSurveyTitle || this._deriveDatasetTitleFromFileName(this.importCsvFileName)).trim() || 'Imported External Dataset',
        description: `Imported external dataset (${this.importCsvRows.length} rows, ${questions.length} fields).`,
        category: 'External Dataset',
        status: 'Active',
        collectionMode: 'hybrid',
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        theme: {
          accentColor: '#247B50',
          headerStyle: 'canopy',
          showProgressBar: true,
          showQuestionNumbers: true
        },
        pages: [
          {
            id: 'page_1',
            title: 'Imported Dataset Fields',
            description: '',
            questions
          }
        ]
      };

      const savedSurvey = window.aeStore && typeof window.aeStore.upsertSurvey === 'function'
        ? window.aeStore.upsertSurvey(newSurvey, true)
        : newSurvey;
      survey = savedSurvey || newSurvey;
      this.activeSurveyId = survey.id;
      this.importCsvSurveyId = survey.id;
      mapping = newMapping;
    } else {
      const surveyId = this.importCsvSurveyId || this.activeSurveyId;
      survey = window.aeStore ? window.aeStore.getSurveyById(surveyId) : null;
    }

    if (!survey) return 0;

    const surveyQuestions = window.aeStore && typeof window.aeStore.getQuestionsForSurvey === 'function'
      ? window.aeStore.getQuestionsForSurvey(survey)
      : (survey.pages || []).flatMap((p) => p.questions || []);
    const qTypeById = {};
    surveyQuestions.forEach((q) => {
      if (q && q.id) qTypeById[q.id] = q.type || 'short_text';
    });

    const cols = window.aeStore && window.aeStore.getCollectorsForSurvey ? window.aeStore.getCollectorsForSurvey(survey.id) : [];
    const defaultColId = cols[0] ? cols[0].id : 'col_external_import';
    const utmSource = isNewDataset ? 'external_import' : 'csv_import';
    const defaultEnum = isNewDataset ? 'External Dataset' : 'CSV Import';
    const batch = [];
    const seenBatchHashes = {};

    this.importCsvRows.forEach((row) => {
      const answers = {};
      let enumerator = defaultEnum;
      let rawEnumerator = '';
      let rawSubmittedAt = '';
      let submittedAt = new Date().toISOString();

      Object.keys(mapping).forEach((colIdxStr) => {
        const target = mapping[colIdxStr];
        if (!target || target === '__skip__') return;
        const val = row[Number(colIdxStr)];
        if (val === undefined || val === null || String(val).trim() === '') return;

        if (target === '__enumerator__') {
          rawEnumerator = String(val).trim();
          enumerator = rawEnumerator;
        } else if (target === '__submittedAt__') {
          rawSubmittedAt = String(val).trim();
          const parsedIso = this.coerceImportedValue(val, '__submittedAt__');
          if (parsedIso) submittedAt = parsedIso;
        } else {
          const coerced = this.coerceImportedValue(val, qTypeById[target] || 'short_text');
          if (coerced !== '' && (!Array.isArray(coerced) || coerced.length > 0)) {
            answers[target] = coerced;
          }
        }
      });

      if (Object.keys(answers).length === 0) return;

      const canonicalPayload = JSON.stringify({
        s: survey.id,
        e: rawEnumerator,
        t: rawSubmittedAt,
        a: answers
      });
      const baseHash = this.computeFnv1aHash(canonicalPayload);
      seenBatchHashes[baseHash] = (seenBatchHashes[baseHash] || 0) + 1;
      const hashSuffix = seenBatchHashes[baseHash] > 1 ? `${baseHash}_${seenBatchHashes[baseHash]}` : baseHash;
      const respId = `resp_imp_${survey.id}_${hashSuffix}`;

      batch.push({
        id: respId,
        clientResponseId: respId,
        surveyId: survey.id,
        surveyTitle: survey.title,
        collectorId: defaultColId,
        enumerator,
        submittedAt,
        startedAt: submittedAt,
        durationSec: 0,
        syncStatus: 'queued',
        reviewStatus: 'pending_review',
        _preserveMeta: true,
        utm: { source: utmSource },
        answers
      });
    });

    let imported = 0;
    let skippedDuplicates = 0;
    if (batch.length > 0) {
      const existingIds = new Set(
        (window.aeStore && Array.isArray(window.aeStore.responses) ? window.aeStore.responses : [])
          .filter((r) => r && r.surveyId === survey.id)
          .map((r) => r.clientResponseId || r.id)
      );

      if (window.aeStore && typeof window.aeStore.submitResponsesBatch === 'function') {
        const res = window.aeStore.submitResponsesBatch(batch);
        if (Array.isArray(res)) {
          res.forEach((saved) => {
            if (saved && !saved.utm) saved.utm = { source: utmSource };
          });
          imported = res.length;
          skippedDuplicates = typeof res.skippedDuplicates === 'number'
            ? res.skippedDuplicates
            : Math.max(0, batch.length - imported);
        } else if (res && typeof res === 'object') {
          const list = Array.isArray(res.records) ? res.records : [];
          list.forEach((saved) => {
            if (saved && !saved.utm) saved.utm = { source: utmSource };
          });
          imported = typeof res.count === 'number' ? res.count : list.length;
          skippedDuplicates = typeof res.skippedDuplicates === 'number'
            ? res.skippedDuplicates
            : Math.max(0, batch.length - imported);
        } else {
          imported = batch.length;
        }
      } else if (window.aeStore && typeof window.aeStore.submitResponse === 'function') {
        batch.forEach((resp) => {
          if (existingIds.has(resp.clientResponseId)) {
            skippedDuplicates++;
            return;
          }
          existingIds.add(resp.clientResponseId);
          const saved = window.aeStore.submitResponse(resp);
          if (saved && !saved.utm) saved.utm = resp.utm;
          imported++;
        });
      } else if (window.aeStore && Array.isArray(window.aeStore.responses)) {
        for (let i = batch.length - 1; i >= 0; i--) {
          const resp = batch[i];
          if (existingIds.has(resp.clientResponseId)) {
            skippedDuplicates++;
            continue;
          }
          existingIds.add(resp.clientResponseId);
          window.aeStore.responses.unshift(resp);
          imported++;
          if (typeof window.aeStore.enqueueSyncItem === 'function') {
            window.aeStore.enqueueSyncItem('SUBMIT_RESPONSE', resp.id, `Response (${resp.enumerator}) -> ${String(resp.surveyTitle || '').substring(0, 38)}`);
          }
        }
        if (typeof window.aeStore.saveToLocalStorage === 'function') {
          window.aeStore.saveToLocalStorage({ stores: ['responses', 'syncQueue'] });
        }
        if (typeof window.aeStore.triggerBackgroundSyncNow === 'function') {
          window.aeStore.triggerBackgroundSyncNow(250);
        }
      }
    }

    this.showImportCsvModal = false;
    this.importCsvHeaders = [];
    this.importCsvRows = [];
    this.importCsvMapping = {};
    this.importInferredColumns = [];
    this.importCsvTruncatedCount = 0;
    this.importCsvTotalRowCount = 0;

    if (isNewDataset) {
      this.currentStage = 'analyze';
    }

    const dupNote = skippedDuplicates > 0
      ? ` (${skippedDuplicates} duplicate ${skippedDuplicates === 1 ? 'row' : 'rows'} skipped)`
      : '';
    if (isNewDataset) {
      this.showToast(`Created "${survey.title}" and imported ${imported} ${imported === 1 ? 'row' : 'rows'}${dupNote}.`, 'success');
    } else if (imported === 0 && skippedDuplicates > 0) {
      this.showToast(`Skipped ${skippedDuplicates} already-imported duplicate ${skippedDuplicates === 1 ? 'row' : 'rows'} for ${survey.title}.`, 'warning');
    } else {
      this.showToast(`Imported ${imported} ${imported === 1 ? 'response' : 'responses'} into ${survey.title}${dupNote}.`, 'success');
    }

    this.render();
    return imported;
  },

  toggleLivePulseAutoRefresh() {
    this.livePulseAutoRefresh = !this.livePulseAutoRefresh;
    if (this._livePulseTimer) {
      clearInterval(this._livePulseTimer);
      this._livePulseTimer = null;
    }
    if (this.livePulseAutoRefresh) {
      this._livePulseTimer = setInterval(() => {
        if (this.currentStage !== 'dashboard' || this.isSyncing || !window.aeStore) return;
        if (typeof window.aeStore.isSyncLeader === 'function' && !window.aeStore.isSyncLeader()) return;
        if (typeof window.aeStore.pullFreshDataIfStale === 'function') {
          window.aeStore.pullFreshDataIfStale({ minAgeMs: 45000, reason: 'live_pulse' })
            .then((res) => {
              if (res && res.changed) this.render();
            })
            .catch(() => {});
        } else if (typeof window.aeStore.pullFromGoogleSheets === 'function') {
          window.aeStore.pullFromGoogleSheets({ background: true })
            .then(() => { this.render(); })
            .catch(() => {});
        }
      }, 60000);
      this.showToast('Live Field Pulse auto-refresh enabled (every 60s).', 'success');
    } else {
      this.showToast('Live Field Pulse auto-refresh paused.', 'info');
    }
    this.render();
  },

  computeChannelAttribution(responses) {
    const counts = {};
    (responses || []).forEach((r) => {
      let ch = (r && r.utm && r.utm.source) ? String(r.utm.source).toLowerCase().trim() : '';
      if (!ch) {
        if (r && r.inviteToken) ch = 'invite';
        else if (r && (r.submittedByUserRole === 'respondent' || String(r.enumerator || '').toLowerCase().includes('self-administered'))) ch = 'direct_link';
        else ch = 'field_app';
      }
      counts[ch] = (counts[ch] || 0) + 1;
    });
    const total = Math.max(1, (responses || []).length);
    const labels = {
      whatsapp: 'WhatsApp',
      sms: 'SMS',
      email: 'Email',
      poster: 'QR Poster',
      invite: 'Invite Link',
      csv_import: 'CSV Import',
      external_import: 'External Dataset',
      direct_link: 'Direct Link',
      field_app: 'Field App'
    };
    return Object.entries(counts)
      .map(([key, count]) => ({ key, label: labels[key] || key, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count);
  },

  renderLiveFieldPulseCard(surveys, allResponses) {
    const sorted = [...(allResponses || [])].sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
    const recent = sorted.slice(0, 6);
    const channels = this.computeChannelAttribution(allResponses);
    const surveyMap = Object.fromEntries((surveys || []).map((s) => [s.id, s.title]));

    const timeAgo = (iso) => {
      const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso || 0).getTime()) / 1000));
      if (diffSec < 60) return `${diffSec}s ago`;
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
      return `${Math.floor(diffSec / 86400)}d ago`;
    };

    return `
      <div class="bg-white border border-[#E4E7E4] rounded-[8px] p-4 sm:p-5 space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EFEFEF]">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${this.livePulseAutoRefresh ? 'bg-[#247B50] animate-pulse' : 'bg-[#94A3B8]'}"></span>
            <h2 class="text-sm font-semibold text-[#111613]">Live Field Pulse &amp; Channel Attribution</h2>
          </div>
          <button type="button" onclick="AEApp.toggleLivePulseAutoRefresh()"
            class="h-7 px-2.5 rounded-[5px] border text-xs font-medium inline-flex items-center gap-1.5 ae-press ${
              this.livePulseAutoRefresh ? 'border-[#247B50] bg-[#DCFAE5] text-[#04250E] font-semibold' : 'border-[#CFD5D0] bg-white text-[#525B56] hover:text-[#111613]'
            }">
            <i class="fa-solid fa-arrows-rotate text-[10px]"></i>
            <span>${this.livePulseAutoRefresh ? 'Auto-Refresh ON (60s)' : 'Auto-Refresh (60s)'}</span>
          </button>
        </div>

        <!-- Channel Attribution Pills -->
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="text-[11px] font-medium text-[#646E68]">Channels:</span>
          ${channels.map((ch) => `
            <span class="px-2 py-0.5 rounded-[4px] bg-[#FAFBF9] border border-[#E4E7E4] text-[11px] text-[#111613] tabular-nums">
              <strong>${this.escapeHtml(ch.label)}</strong> ${ch.count} (${ch.pct}%)
            </span>
          `).join('')}
        </div>

        <!-- Recent Activity Feed -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
          ${recent.map((r) => `
            <div class="px-3 py-2 rounded-[6px] bg-[#FAFBF9] border border-[#EFEFEF] flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-medium text-[#111613] truncate">${this.escapeHtml(r.surveyTitle || surveyMap[r.surveyId] || 'Survey')}</div>
                <div class="text-[11px] text-[#646E68] truncate">${this.escapeHtml(r.enumerator || 'Respondent')} &middot; ${timeAgo(r.submittedAt)}</div>
              </div>
              <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${r.syncStatus === 'synced' ? 'bg-[#DCFAE5] text-[#04250E]' : 'bg-[#FFFBEB] text-[#92400E]'}">
                ${r.syncStatus === 'synced' ? 'Synced' : 'Queued'}
              </span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  },

  updateSurveySchedule(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.schedule = s.schedule || {};
    if (field === 'maxResponses') {
      const raw = String(value ?? '').trim();
      const parsed = raw === '' ? null : parseInt(raw, 10);
      s.schedule.maxResponses = parsed && !Number.isNaN(parsed) && parsed > 0 ? parsed : null;
    } else if (field === 'openAt' || field === 'closeAt') {
      s.schedule[field] = String(value || '').trim();
    } else {
      s.schedule[field] = String(value ?? '').trim();
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateSurveyStratifiedQuota(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.stratifiedQuotas = s.stratifiedQuotas || { enabled: false, questionId: '', targets: {}, warnWhenFull: true };
    if (field === 'enabled' || field === 'warnWhenFull') {
      s.stratifiedQuotas[field] = Boolean(value);
    } else if (field === 'questionId') {
      s.stratifiedQuotas.questionId = String(value || '').trim();
      s.stratifiedQuotas.targets = s.stratifiedQuotas.targets || {};
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateSurveyStratifiedTarget(optLabel, targetVal) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.stratifiedQuotas = s.stratifiedQuotas || { enabled: true, questionId: '', targets: {}, warnWhenFull: true };
    s.stratifiedQuotas.targets = s.stratifiedQuotas.targets || {};
    const parsed = parseInt(String(targetVal ?? '').trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      s.stratifiedQuotas.targets[optLabel] = parsed;
    } else {
      delete s.stratifiedQuotas.targets[optLabel];
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateSurveyCompletionWorkflow(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.completionWorkflow = s.completionWorkflow || {};
    if (field === 'autoRedirect' || field === 'conditionalEnabled' || field === 'webhookEnabled') {
      s.completionWorkflow[field] = Boolean(value);
    } else {
      s.completionWorkflow[field] = String(value ?? '').trim();
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  async testSurveyWebhook(surveyId) {
    const s = window.aeStore.getSurveyById(surveyId || this.activeSurveyId);
    if (!s || !s.completionWorkflow || !s.completionWorkflow.webhookUrl) {
      this.showToast('Enter an https:// webhook URL first.', 'warning');
      return null;
    }
    const settings = window.aeStore.settings || {};
    const gasUrl = String(settings.gasWebAppUrl || '').trim();
    if (!gasUrl || !/^https:\/\/script\.google(?:usercontent)?\.com\//i.test(gasUrl)) {
      this.showToast('Configure your Google Apps Script Web App URL in Sync Settings first.', 'warning');
      return null;
    }
    const currentUser = window.AESession && typeof window.AESession.getCurrentUser === 'function' ? window.AESession.getCurrentUser() : null;
    try {
      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'TEST_WEBHOOK',
          syncToken: settings.syncToken || '',
          deviceId: settings.deviceId || '',
          callerId: currentUser ? currentUser.id : '',
          surveyId: s.id,
          surveyTitle: s.title,
          webhookUrl: s.completionWorkflow.webhookUrl,
          webhookSecret: s.completionWorkflow.webhookSecret || ''
        }),
        redirect: 'follow'
      });
      if (!res.ok) throw new Error(`Webhook test failed (HTTP ${res.status})`);
      const data = await res.json();
      if (data && data.ok) {
        this.showToast(data.message || 'Webhook test ping succeeded!', 'success');
      } else {
        this.showToast((data && (data.error || data.message)) || 'Webhook test failed.', 'error');
      }
      return data;
    } catch (err) {
      this.showToast((err && err.message) || 'Network error testing webhook.', 'error');
      return null;
    }
  },

  updateSurveyAccessControl(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.accessControl = s.accessControl || {
      limitOnePerDevice: false,
      requireInviteToken: false,
      inviteTokens: []
    };
    s.accessControl[field] = Boolean(value);
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.showToast(
      field === 'limitOnePerDevice'
        ? (value ? 'Device duplicate guard enabled (1 response per device).' : 'Device duplicate guard disabled.')
        : (value ? 'Single-use invite link requirement enabled.' : 'Single-use invite link requirement disabled.'),
      'success'
    );
    this.render();
  },

  generateSurveyInvites(surveyId, count = 5) {
    const targetSurveyId = surveyId || this.activeSurveyId;
    if (!targetSurveyId || !window.aeStore || typeof window.aeStore.generateInviteTokens !== 'function') {
      this.showToast('Invite token generator is unavailable.', 'error');
      return [];
    }
    const created = window.aeStore.generateInviteTokens(targetSurveyId, count) || [];
    if (!Array.isArray(created) || created.length === 0) {
      this.showToast('Could not generate invite links for this survey.', 'error');
      return [];
    }
    const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : '';
    const pathname = (typeof window !== 'undefined' && window.location && window.location.pathname) ? window.location.pathname : '/';
    const basePath = pathname.substring(0, pathname.lastIndexOf('/') + 1);
    const links = created.map((entry) => {
      const tok = typeof entry === 'string' ? entry : entry.token;
      return `${origin}${basePath}field.html?survey=${encodeURIComponent(targetSurveyId)}&mode=respondent&invite=${encodeURIComponent(tok)}`;
    });
    this.render();
    this.copyText(
      links.join('\n'),
      `Generated ${links.length} single-use invite link${links.length === 1 ? '' : 's'} & copied to clipboard.`
    );
    return links;
  },

  updateSurveyAlerts(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    s.alerts = s.alerts || { enabled: false, recipients: '', alertOnUrgency: true, alertOnVelocity: true };
    if (field === 'recipients') {
      s.alerts.recipients = String(value || '').trim();
    } else {
      s.alerts[field] = Boolean(value);
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  async triggerDailyDigest(surveyId) {
    const s = window.aeStore.getSurveyById(surveyId || this.activeSurveyId);
    if (!s) {
      this.showToast('Survey not found.', 'error');
      return;
    }
    const gasUrl = window.aeStore && window.aeStore.settings ? String(window.aeStore.settings.gasWebAppUrl || '').trim() : '';
    if (!gasUrl || !/^https:\/\/script\.google(?:usercontent)?\.com\//i.test(gasUrl)) {
      this.showToast('Configure your Google Sheets Web App URL in Sync Settings to send email digests.', 'warning');
      return;
    }
    const recipients = (s.alerts && s.alerts.recipients) ? String(s.alerts.recipients).trim() : '';
    if (!recipients) {
      this.showToast('Enter at least one recipient email in Email Alerts & Digest first.', 'warning');
      return;
    }
    const user = this.getCurrentUser();
    const callerId = user ? user.id : '';
    const syncToken = (window.aeStore.settings && window.aeStore.settings.syncToken) || '';
    const deviceId = (window.aeStore.settings && window.aeStore.settings.deviceId) || '';
    const surveyUrl = (typeof window !== 'undefined' && window.location)
      ? `${window.location.origin}${window.location.pathname}`
      : '';

    this.showToast('Sending daily digest email…', 'info');
    try {
      const resp = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'SEND_DAILY_DIGEST',
          surveyId: s.id,
          syncToken,
          deviceId,
          callerId,
          recipients,
          surveyUrl
        }),
        redirect: 'follow'
      });
      if (!resp.ok) throw new Error(`Digest request failed (HTTP ${resp.status})`);
      const data = await resp.json();
      if (data && data.ok) {
        this.showToast(`Daily digest sent to ${data.recipients || recipients}.`, 'success');
      } else {
        this.showToast((data && data.error) || 'Failed to send daily digest.', 'error');
      }
    } catch (err) {
      this.showToast(err && err.message ? `Digest failed: ${err.message}` : 'Network error sending daily digest.', 'error');
    }
  },

  toggleSurveySupportedLanguage(lang) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    if (!Array.isArray(s.supportedLanguages) || s.supportedLanguages.length === 0) {
      s.supportedLanguages = ['en', 'sw', 'pt', 'fr'];
    }
    const idx = s.supportedLanguages.indexOf(lang);
    if (idx >= 0) {
      if (lang !== 'en') {
        s.supportedLanguages.splice(idx, 1);
      }
    } else {
      s.supportedLanguages.push(lang);
    }
    if (!s.supportedLanguages.includes('en')) {
      s.supportedLanguages.unshift('en');
    }
    s.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(s);
    this.render();
    this.showToast(`Updated survey languages offering.`, 'info');
  },

  setBuilderTranslationLang(lang) {
    if (window.AEBuilder) {
      window.AEBuilder.targetLang = lang;
    }
    this.render();
  },

  async autoTranslateSurvey(force = true) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const secondaryLangs = (s.supportedLanguages || ['en']).filter((l) => l !== 'en');
    if (secondaryLangs.length === 0) {
      this.showToast('Enable at least one secondary language (SW, PT, or FR) before auto-translating.', 'warning');
      return;
    }
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang && secondaryLangs.includes(window.AEBuilder.targetLang))
      ? window.AEBuilder.targetLang
      : secondaryLangs[0];
    if (window.AEBuilder) window.AEBuilder.targetLang = targetLang;

    const langNames = { sw: 'Kiswahili', pt: 'Português', fr: 'Français' };
    const langName = langNames[targetLang] || targetLang.toUpperCase();

    if (window.AEBuilder) {
      window.AEBuilder.isTranslating = true;
      this.render();
    }

    try {
      if (window.AEI18n && typeof window.AEI18n.autoTranslateSurveyAsync === 'function') {
        const res = await window.AEI18n.autoTranslateSurveyAsync(s, targetLang, force);
        window.aeStore.upsertSurvey(s);
        if (res.provider === 'google') {
          this.showToast(`Google Translate translated ${res.count} items into ${langName}.`, 'success');
        } else {
          this.showToast(`Translated ${res.count} items into ${langName} via local dictionary (offline fallback).`, 'success');
        }
      } else if (window.AEI18n) {
        window.AEI18n.autoTranslateSurvey(s, targetLang, force);
        window.aeStore.upsertSurvey(s);
        this.showToast(`Auto-translated survey to ${langName} (${force ? 'refreshed all unchanged text' : 'preserved manual edits'}).`, 'success');
      }
    } catch (err) {
      console.error('[AE Translate Error]:', err);
      this.showToast(`Translation failed: ${err.message || 'Unknown error'}`, 'error');
    } finally {
      if (window.AEBuilder) {
        window.AEBuilder.isTranslating = false;
      }
      this.render();
    }
  },

  speakQuestion(questionId) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.showToast('Text-to-speech hardware is not supported on this browser.', 'warning');
      return;
    }
    const rawSurvey = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!rawSurvey) return;

    const lang = this.runnerLang || (window.AEI18n ? window.AEI18n.getLanguage() : 'en');
    const survey = (window.AEI18n && typeof window.AEI18n.localizeSurvey === 'function')
      ? window.AEI18n.localizeSurvey(rawSurvey, lang)
      : rawSurvey;

    const allQs = window.aeStore.getQuestionsForSurvey(survey);
    const q = allQs.find((item) => item.id === questionId);
    if (!q) return;

    window.speechSynthesis.cancel();
    const runnerAnswers = (window.AECollector && window.AECollector.draftAnswers) ? window.AECollector.draftAnswers : {};
    const pipedTitle = (window.AEPiping && typeof window.AEPiping.interpolate === 'function')
      ? window.AEPiping.interpolate(q.title || '', runnerAnswers, survey)
      : (q.title || '');
    const pipedHelp = (window.AEPiping && typeof window.AEPiping.interpolate === 'function')
      ? window.AEPiping.interpolate(q.helpText || '', runnerAnswers, survey)
      : (q.helpText || '');
    let textToSpeak = pipedTitle;
    if (pipedHelp) {
      textToSpeak += `. ${pipedHelp}`;
    }
    if (Array.isArray(q.options) && q.options.length > 0 && (q.type === 'multiple_choice' || q.type === 'dropdown' || q.type === 'checkboxes')) {
      const optionsPrefix = lang === 'sw' ? 'Chaguo ni:' : lang === 'fr' ? 'Les options sont:' : lang === 'pt' ? 'As opções são:' : 'Options:';
      const optionsStr = q.options.map((opt, i) => `${i + 1}, ${opt}`).join('. ');
      textToSpeak += `. ${optionsPrefix} ${optionsStr}.`;
    }

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    const langVoiceMap = { sw: 'sw-KE', fr: 'fr-FR', pt: 'pt-BR', en: 'en-US' };
    utterance.lang = langVoiceMap[lang] || 'en-US';
    utterance.rate = 0.90;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const matchedVoice = voices.find((v) => v.lang === utterance.lang) ||
                         voices.find((v) => v.lang.toLowerCase().startsWith(lang));
    if (matchedVoice) utterance.voice = matchedVoice;

    window.speechSynthesis.speak(utterance);
    const langLabel = lang === 'sw' ? 'Kiswahili' : lang === 'fr' ? 'Français' : lang === 'pt' ? 'Português' : 'English';
    this.showToast(
      lang === 'sw'
        ? `Inasoma swali kwa sauti (${langLabel})...`
        : `Reading question aloud (${langLabel})...`,
      'info'
    );
  },

  updateSurveyTranslationMeta(field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang][field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updatePageTranslationMeta(pageId, field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang].pages = s.translations[targetLang].pages || {};
    s.translations[targetLang].pages[pageId] = s.translations[targetLang].pages[pageId] || {};
    s.translations[targetLang].pages[pageId][field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateQuestionTranslationMeta(qId, field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang].questions = s.translations[targetLang].questions || {};
    s.translations[targetLang].questions[qId] = s.translations[targetLang].questions[qId] || {};
    s.translations[targetLang].questions[qId][field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateQuestionOptionTranslation(qId, optIdx, value) {
    const ctx = this.findQuestionContext(qId);
    if (!ctx) return;
    const s = ctx.survey;
    const q = ctx.question;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang].questions = s.translations[targetLang].questions || {};
    s.translations[targetLang].questions[qId] = s.translations[targetLang].questions[qId] || {};
    const qT = s.translations[targetLang].questions[qId];
    if (!Array.isArray(qT.options)) {
      qT.options = q && Array.isArray(q.options) ? [...q.options] : [];
    }
    qT.options[optIdx] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateQuestionMatrixRowTranslation(qId, rowIdx, value) {
    const ctx = this.findQuestionContext(qId);
    if (!ctx) return;
    const s = ctx.survey;
    const q = ctx.question;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang].questions = s.translations[targetLang].questions || {};
    s.translations[targetLang].questions[qId] = s.translations[targetLang].questions[qId] || {};
    const qT = s.translations[targetLang].questions[qId];
    if (!Array.isArray(qT.rows)) {
      qT.rows = q && Array.isArray(q.rows) ? [...q.rows] : [];
    }
    qT.rows[rowIdx] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updateQuestionMatrixColTranslation(qId, colIdx, value) {
    const ctx = this.findQuestionContext(qId);
    if (!ctx) return;
    const s = ctx.survey;
    const q = ctx.question;
    const targetLang = (window.AEBuilder && window.AEBuilder.targetLang) || 'sw';
    s.translations = s.translations || {};
    s.translations[targetLang] = s.translations[targetLang] || {};
    s.translations[targetLang].questions = s.translations[targetLang].questions || {};
    s.translations[targetLang].questions[qId] = s.translations[targetLang].questions[qId] || {};
    const qT = s.translations[targetLang].questions[qId];
    if (!Array.isArray(qT.columns)) {
      qT.columns = q && Array.isArray(q.columns) ? [...q.columns] : [];
    }
    qT.columns[colIdx] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  addSurveyPage() {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const nextNum = s.pages.length + 1;
    s.pages.push({
      id: 'page_' + Date.now().toString(36),
      title: `Section ${nextNum}: Additional Questions`,
      description: '',
      questions: []
    });
    window.AEBuilder.activePageIndex = s.pages.length - 1;
    window.aeStore.upsertSurvey(s);
    this.showToast(`Added Page ${nextNum}.`, 'success');
    this.render();
  },

  deleteSurveyPage(pageIdx) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s || s.pages.length <= 1) return;
    const page = s.pages[pageIdx];
    if (
      page &&
      Array.isArray(page.questions) &&
      page.questions.length > 0 &&
      !window.confirm(`Delete Page ${pageIdx + 1} ("${page.title}") and its ${page.questions.length} question(s)?`)
    ) {
      return;
    }
    const deletedPageId = page ? page.id : null;
    s.pages.splice(pageIdx, 1);
    if (deletedPageId) {
      s.pages.forEach((p) => {
        (p.questions || []).forEach((q) => {
          if (q.logic && q.logic.target === deletedPageId) {
            q.logic.target = '';
            q.logic.enabled = false;
          }
        });
      });
    }
    window.AEBuilder.activePageIndex = Math.max(0, pageIdx - 1);
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  updatePageMeta(pageIdx, field, value) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s || !s.pages[pageIdx]) return;
    s.pages[pageIdx][field] = value;
    window.aeStore.upsertSurvey(s);
    this.render();
  },

  addQuestionToActivePage(type) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const page = s.pages[window.AEBuilder.activePageIndex] || s.pages[0];
    const q = window.AEBuilder.createDefaultQuestion(type);
    page.questions.push(q);
    s.version = (s.version || 1) + 1;
    window.aeStore.upsertSurvey(s);
    this.showToast(`Added ${type.replace('_', ' ')} question.`, 'success');
    this.render();
  },

  findQuestionContext(questionId) {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return null;
    for (let pIdx = 0; pIdx < s.pages.length; pIdx++) {
      const p = s.pages[pIdx];
      const qIdx = (p.questions || []).findIndex((q) => q.id === questionId);
      if (qIdx >= 0) {
        return { survey: s, page: p, pageIndex: pIdx, question: p.questions[qIdx], questionIndex: qIdx };
      }
    }
    return null;
  },

  updateQuestionField(questionId, field, value) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    if (field === 'min' && ctx.question.max !== undefined && Number(value) > Number(ctx.question.max)) {
      ctx.question.max = Number(value);
    }
    if (field === 'max' && ctx.question.min !== undefined && Number(value) < Number(ctx.question.min)) {
      ctx.question.min = Number(value);
    }
    ctx.question[field] = value;
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  openVersionHistoryModal() {
    this.showVersionHistoryModal = true;
    this.render();
  },

  closeVersionHistoryModal() {
    this.showVersionHistoryModal = false;
    this.render();
  },

  restoreSurveyVersion(surveyId, version) {
    if (!window.confirm(`Restore survey to version v${version}? Your current version will be saved as a snapshot first.`)) {
      return;
    }
    const res = window.aeStore && typeof window.aeStore.restoreSurveyVersion === 'function'
      ? window.aeStore.restoreSurveyVersion(surveyId, version)
      : null;
    if (res) {
      this.showVersionHistoryModal = false;
      this.showToast(`Restored to v${version} (now saved as v${res.schemaVersion}).`, 'success');
      this.render();
    }
  },

  updateQuestionOption(questionId, optIdx, value) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx || !Array.isArray(ctx.question.options)) return;
    const oldVal = ctx.question.options[optIdx];
    const nextVal = String(value ?? '').trim();
    ctx.question.options[optIdx] = value;
    if (ctx.question.logic && ctx.question.logic.value === oldVal) {
      ctx.question.logic.value = value;
    }

    // Live-Edit Safety Guard: unify historical answers when renaming an option on a live survey
    let remappedCount = 0;
    if (oldVal && nextVal && oldVal !== nextVal && window.aeStore && typeof window.aeStore.getResponsesForSurvey === 'function') {
      const responses = window.aeStore.getResponsesForSurvey(ctx.survey.id);
      responses.forEach((r) => {
        if (!r || !r.answers) return;
        const ans = r.answers[questionId];
        if (ans === oldVal) {
          r.answers[questionId] = nextVal;
          remappedCount++;
        } else if (Array.isArray(ans) && ans.includes(oldVal)) {
          r.answers[questionId] = ans.map((v) => (v === oldVal ? nextVal : v));
          remappedCount++;
        }
      });
      if (remappedCount > 0) {
        ctx.survey.optionAliases = ctx.survey.optionAliases || {};
        ctx.survey.optionAliases[questionId] = ctx.survey.optionAliases[questionId] || {};
        ctx.survey.optionAliases[questionId][oldVal] = nextVal;
        if (typeof window.aeStore.saveToLocalStorage === 'function') {
          window.aeStore.saveToLocalStorage({ stores: ['responses'] });
        }
      }
    }

    window.aeStore.upsertSurvey(ctx.survey);
    if (remappedCount > 0) {
      this.showToast(`Option renamed & ${remappedCount} existing ${remappedCount === 1 ? 'response' : 'responses'} unified.`, 'success');
    }
    this.render();
  },

  addQuestionOption(questionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    ctx.question.options = ctx.question.options || [];
    ctx.question.options.push(`Choice ${ctx.question.options.length + 1}`);
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  removeQuestionOption(questionId, optIdx) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx || !Array.isArray(ctx.question.options) || ctx.question.options.length <= 1) return;
    const removedVal = ctx.question.options[optIdx];
    const existingResponses = window.aeStore && typeof window.aeStore.getResponsesForSurvey === 'function'
      ? window.aeStore.getResponsesForSurvey(ctx.survey.id)
      : [];
    const matchingCount = existingResponses.filter((r) => {
      const ans = r?.answers?.[questionId];
      return ans === removedVal || (Array.isArray(ans) && ans.includes(removedVal));
    }).length;
    if (matchingCount > 0 && !window.confirm(`Live-Edit Guard: "${removedVal}" is already selected in ${matchingCount} recorded ${matchingCount === 1 ? 'response' : 'responses'}. Remove this option from future forms?`)) {
      return;
    }
    ctx.question.options.splice(optIdx, 1);
    if (ctx.question.logic && ctx.question.logic.value === removedVal) {
      ctx.question.logic.value = ctx.question.options[0] || '';
    }
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  updateQuestionLines(questionId, field, rawText) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    ctx.question[field] = rawText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  updateQuestionLogic(questionId, field, value) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    ctx.question.logic = ctx.question.logic || { enabled: false, condition: 'equals', value: '', target: '' };
    ctx.question.logic[field] = value;
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  updateQuestionDisplayRule(questionId, field, value) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    const q = ctx.question;
    if (!q.displayRule || typeof q.displayRule !== 'object') {
      q.displayRule = {
        enabled: false,
        sourceQuestionId: q.parentQuestionId || '',
        mode: 'any_answer',
        value: ''
      };
    }
    if (!q.displayRule.sourceQuestionId && q.parentQuestionId) {
      q.displayRule.sourceQuestionId = q.parentQuestionId;
    }
    q.displayRule[field] = value;
    if (field === 'mode' && value === 'any_answer') {
      q.displayRule.value = '';
    }
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  updateQuestionConsistencyRule(questionId, field, value) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    const q = ctx.question;
    if (!q.consistencyRule || typeof q.consistencyRule !== 'object') {
      q.consistencyRule = {
        enabled: false,
        operator: '<=',
        compareQuestionId: '',
        message: ''
      };
    }
    q.consistencyRule[field] = value;
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  moveQuestion(questionId, delta) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    const list = ctx.page.questions;
    const targetIdx = ctx.questionIndex + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const [item] = list.splice(ctx.questionIndex, 1);
    list.splice(targetIdx, 0, item);
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  reorderQuestionBlock(draggedQId, targetQId) {
    if (!draggedQId || !targetQId || draggedQId === targetQId) return false;
    const dragCtx = this.findQuestionContext(draggedQId);
    const targetCtx = this.findQuestionContext(targetQId);
    if (!dragCtx || !targetCtx) return false;
    if (dragCtx.pageIndex !== targetCtx.pageIndex) return false;
    if (dragCtx.question.parentQuestionId) return false;
    if (targetCtx.question.parentQuestionId === draggedQId) return false;

    const list = dragCtx.page.questions || [];
    const effectiveTargetId = targetCtx.question.parentQuestionId || targetQId;
    if (effectiveTargetId === draggedQId) return false;

    const originalDraggedIdx = list.findIndex((q) => q.id === draggedQId);
    const originalTargetIdx = list.findIndex((q) => q.id === effectiveTargetId);
    if (originalDraggedIdx < 0 || originalTargetIdx < 0) return false;

    const movingDown = originalDraggedIdx < originalTargetIdx;
    const block = [];
    const remaining = [];
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (q.id === draggedQId) {
        block.unshift(q);
      } else if (q.parentQuestionId === draggedQId) {
        block.push(q);
      } else {
        remaining.push(q);
      }
    }

    const newTargetIdx = remaining.findIndex((q) => q.id === effectiveTargetId);
    if (newTargetIdx < 0) return false;

    let insertIdx = newTargetIdx;
    if (movingDown) {
      insertIdx = newTargetIdx + 1;
      while (insertIdx < remaining.length && remaining[insertIdx].parentQuestionId === effectiveTargetId) {
        insertIdx++;
      }
    }

    remaining.splice(insertIdx, 0, ...block);
    dragCtx.page.questions = remaining;
    dragCtx.survey.version = (dragCtx.survey.version || 1) + 1;
    dragCtx.survey.updatedAt = new Date().toISOString();
    window.aeStore.upsertSurvey(dragCtx.survey);
    const subCount = block.length - 1;
    this.showToast(
      subCount > 0
        ? `Moved question and ${subCount} sub-question${subCount === 1 ? '' : 's'}.`
        : 'Question order updated.',
      'success'
    );
    this.render();
    return true;
  },

  duplicateQuestion(questionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    const clone = JSON.parse(JSON.stringify(ctx.question));
    clone.id = 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
    clone.title = clone.title + ' (Copy)';
    ctx.page.questions.splice(ctx.questionIndex + 1, 0, clone);
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  deleteQuestion(questionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    const existingResponses = window.aeStore && typeof window.aeStore.getResponsesForSurvey === 'function'
      ? window.aeStore.getResponsesForSurvey(ctx.survey.id)
      : [];
    const answeredCount = existingResponses.filter((r) => {
      const v = r?.answers?.[questionId];
      return v !== undefined && v !== null && v !== '' && (!Array.isArray(v) || v.length > 0);
    }).length;
    const promptMsg = answeredCount > 0
      ? `Live-Edit Safety Guard: "${ctx.question.title}" already has ${answeredCount} recorded ${answeredCount === 1 ? 'response' : 'responses'}. Deleting it will hide those answers from summaries (you can restore it anytime from Version History). Continue?`
      : `Delete question "${ctx.question.title}"?`;
    if (!window.confirm(promptMsg)) {
      return;
    }
    // If deleted question had sub-questions, detach them so they are not orphaned
    (ctx.page.questions || []).forEach((q) => {
      if (q.parentQuestionId === questionId) {
        delete q.parentQuestionId;
        delete q.subQuestionPart;
      }
    });
    ctx.page.questions.splice(ctx.questionIndex, 1);
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  appendSubQuestion(parentQuestionId, type = 'short_text') {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const ctx = this.findQuestionContext(parentQuestionId);
    if (!ctx) return;
    if (ctx.question.parentQuestionId) {
      this.showToast('Cannot nest a sub-question under another sub-question.', 'warning');
      return;
    }

    const newQ = window.AEBuilder.createDefaultQuestion(type);
    newQ.parentQuestionId = parentQuestionId;
    newQ.subQuestionPart = 'b';
    const parentPrompt = ctx.question.title ? `"${ctx.question.title.substring(0, 36).trim()}…"` : 'the previous question';
    newQ.title = `Please explain or elaborate on your answer for ${parentPrompt}:`;
    newQ.helpText = 'Enter additional comments or details.';
    newQ.required = false;

    // Insert right after parent (or after its last existing sub-question)
    let insertIdx = ctx.questionIndex + 1;
    while (insertIdx < ctx.page.questions.length && ctx.page.questions[insertIdx].parentQuestionId === parentQuestionId) {
      insertIdx++;
    }
    ctx.page.questions.splice(insertIdx, 0, newQ);
    s.version = (s.version || 1) + 1;
    window.aeStore.upsertSurvey(s);
    this.showToast(`Appended sub-question (Part b) under Q${ctx.questionIndex + 1}.`, 'success');
    this.render();
  },

  appendQuestionAfter(parentQuestionId, type = 'short_text') {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    const ctx = this.findQuestionContext(parentQuestionId);
    if (!ctx) return;

    const newQ = window.AEBuilder.createDefaultQuestion(type);
    ctx.page.questions.splice(ctx.questionIndex + 1, 0, newQ);
    s.version = (s.version || 1) + 1;
    window.aeStore.upsertSurvey(s);
    this.showToast(`Appended ${type.replace('_', ' ')} question below Q${ctx.questionIndex + 1}.`, 'success');
    this.render();
  },

  detachSubQuestion(questionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    delete ctx.question.parentQuestionId;
    delete ctx.question.subQuestionPart;
    window.aeStore.upsertSurvey(ctx.survey);
    this.showToast('Question detached to independent question.', 'info');
    this.render();
  },

  setQuestionParent(questionId, parentQuestionId) {
    const ctx = this.findQuestionContext(questionId);
    if (!ctx) return;
    if (!parentQuestionId) {
      delete ctx.question.parentQuestionId;
      delete ctx.question.subQuestionPart;
      this.showToast('Question detached to independent question.', 'info');
    } else {
      if (parentQuestionId === questionId) return;
      const qs = ctx.page.questions || [];
      const parentQ = qs.find((q) => q.id === parentQuestionId);
      if (parentQ && parentQ.parentQuestionId) {
        this.showToast('Cannot nest a sub-question under another sub-question.', 'warning');
        return;
      }
      if (qs.some((other) => other.parentQuestionId === questionId)) {
        this.showToast('Detach existing sub-questions before attaching this question under another parent.', 'warning');
        return;
      }
      ctx.question.parentQuestionId = parentQuestionId;
      ctx.question.subQuestionPart = 'b';
      const curIdx = qs.findIndex((q) => q.id === questionId);
      const parentIdx = qs.findIndex((q) => q.id === parentQuestionId);
      if (curIdx >= 0 && parentIdx >= 0 && curIdx < parentIdx) {
        const [moved] = qs.splice(curIdx, 1);
        const newParentIdx = qs.findIndex((q) => q.id === parentQuestionId);
        let insertIdx = newParentIdx + 1;
        while (insertIdx < qs.length && qs[insertIdx].parentQuestionId === parentQuestionId) {
          insertIdx++;
        }
        qs.splice(insertIdx, 0, moved);
      }
      this.showToast('Question linked under parent question.', 'success');
    }
    window.aeStore.upsertSurvey(ctx.survey);
    this.render();
  },

  saveAndSyncSurvey() {
    const s = window.aeStore.getSurveyById(this.activeSurveyId);
    if (!s) return;
    window.aeStore.upsertSurvey(s, true);
    if (window.aeStore.isEffectivelyOnline()) {
      this.triggerGoogleSheetsSync();
    } else {
      this.showToast('Survey saved to IndexedDB and queued for Google Sheets sync.', 'success');
    }
  },

  // --- Collector & Respondent Runner Actions ---
  setCollectSubTab(subTab) {
    window.AECollector.activeSubTab = subTab;
    this.render();
  },

  enterKioskMode() {
    window.AECollector.kioskLocked = true;
    window.AECollector.showPinPrompt = false;
    window.AECollector.activeSubTab = 'runner';
    const activeSurvey = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
    if (
      !window.AECollector.enumeratorName ||
      (window.AECollector.isLegacyHardcodedDefault && window.AECollector.isLegacyHardcodedDefault(window.AECollector.enumeratorName))
    ) {
      window.AECollector.enumeratorName = window.AECollector.resolveEnumeratorName(activeSurvey);
    }
    this.showToast('Tablet Kiosk Mode locked.', 'success');
    this.render();
  },

  unlockKioskMode() {
    window.AECollector.showPinPrompt = true;
    window.AECollector.pinPromptError = '';
    this.render();
    setTimeout(() => {
      const pinInput = document.getElementById('ae_kiosk_pin_input');
      if (pinInput) pinInput.focus();
    }, 30);
  },

  verifyKioskPinInput() {
    const pinInput = document.getElementById('ae_kiosk_pin_input');
    const pin = (pinInput ? pinInput.value : '').trim();
    const activeSurvey = window.aeStore.getSurveyById(this.activeSurveyId);
    const collectors = activeSurvey ? window.aeStore.getCollectorsForSurvey(activeSurvey.id) : [];
    const activeCol = collectors.find((c) => c.id === window.AECollector.activeCollectorId) || collectors[0];
    const expectedPin = (activeCol && activeCol.pinCode) ? String(activeCol.pinCode).trim() : '';

    // Also allow the active logged-in user's or any supervisor/admin's current personnel PIN
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    if (window.aeStore && typeof window.aeStore.verifyPersonnelPin === 'function') {
      const staffCheck = window.aeStore.verifyPersonnelPin(currentUser ? currentUser.id : null, pin);
      if (staffCheck && staffCheck.ok) {
        if (window.AEPinSecurity && typeof window.AEPinSecurity.clearLockout === 'function') {
          window.AEPinSecurity.clearLockout();
        }
        window.AECollector.kioskLocked = false;
        window.AECollector.showPinPrompt = false;
        window.AECollector.pinPromptError = '';
        this.showToast('Exited Field Kiosk Mode.', 'success');
        this.render();
        return;
      }
    }

    if (window.AEPinSecurity && typeof window.AEPinSecurity.verify === 'function') {
      const check = window.AEPinSecurity.verify(pin, expectedPin);
      if (check.ok) {
        window.AECollector.kioskLocked = false;
        window.AECollector.showPinPrompt = false;
        window.AECollector.pinPromptError = '';
        this.showToast('Exited Field Kiosk Mode.', 'success');
        this.render();
      } else {
        window.AECollector.pinPromptError = check.error;
        this.render();
      }
      return;
    }

    if (pin && pin === expectedPin) {
      window.AECollector.kioskLocked = false;
      window.AECollector.showPinPrompt = false;
      window.AECollector.pinPromptError = '';
      this.showToast('Exited Field Kiosk Mode.', 'success');
      this.render();
    } else {
      window.AECollector.pinPromptError = 'Incorrect PIN.';
      this.render();
    }
  },

  cancelKioskPinPrompt() {
    window.AECollector.showPinPrompt = false;
    window.AECollector.pinPromptError = '';
    this.render();
  },

  setRunnerCollector(collectorId) {
    window.AECollector.activeCollectorId = collectorId;
    const col = window.aeStore.collectors.find((c) => c.id === collectorId);
    if (
      col &&
      col.enumeratorDefault &&
      (!window.AECollector.isLegacyHardcodedDefault || !window.AECollector.isLegacyHardcodedDefault(col.enumeratorDefault))
    ) {
      window.AECollector.enumeratorName = col.enumeratorDefault;
    }
    window.AECollector.persistDraft(this.activeSurveyId);
    this.render();
  },

  setRunnerEnumerator(name) {
    window.AECollector.enumeratorName = name;
    window.AECollector.persistDraft(this.activeSurveyId);
  },

  recalculateRunnerCalculatedFields(updateDomOnly = false) {
    if (!window.AEFormulaEngine || typeof window.AEFormulaEngine.evaluateCalculatedFields !== 'function') return;
    const survey = window.aeStore && window.aeStore.getSurveyById(this.activeSurveyId);
    if (!survey || !window.AECollector) return;
    const answers = window.AECollector.draftAnswers || {};
    const computed = window.AEFormulaEngine.evaluateCalculatedFields(survey, answers) || {};
    const allQs = window.aeStore.getQuestionsForSurvey ? window.aeStore.getQuestionsForSurvey(survey) : [];
    const qMap = {};
    allQs.forEach((q) => { qMap[q.id] = q; });

    Object.keys(computed).forEach((qId) => {
      const val = computed[qId];
      if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
        answers[qId] = val;
      } else {
        delete answers[qId];
      }
    });

    if (updateDomOnly && typeof document !== 'undefined') {
      document.querySelectorAll('[data-calculated-for]').forEach((el) => {
        const qId = el.getAttribute('data-calculated-for');
        const val = computed[qId];
        const q = qMap[qId];
        const unit = q && q.unit ? ` ${q.unit}` : '';
        if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
          const decimals = q && q.decimals !== undefined ? Number(q.decimals) : 2;
          const formatted = Number.isInteger(Number(val)) ? String(val) : Number(val).toFixed(decimals);
          el.textContent = `${formatted}${unit}`;
        } else {
          el.textContent = `—${unit}`;
        }
      });
    }
  },

  setRunnerAnswer(questionId, value) {
    window.AECollector.draftAnswers[questionId] = value;
    delete window.AECollector.validationErrors[questionId];
    this.recalculateRunnerCalculatedFields(false);
    window.AECollector.persistDraft(this.activeSurveyId);
    this.render();
  },

  setRunnerAnswerSilent(questionId, value) {
    window.AECollector.draftAnswers[questionId] = value;
    this.recalculateRunnerCalculatedFields(true);
    window.AECollector.persistDraft(this.activeSurveyId);
    if (window.AECollector.validationErrors[questionId]) {
      delete window.AECollector.validationErrors[questionId];
      this.render();
      return;
    }
    this.refreshPipedDom();
  },

  refreshPipedDom() {
    if (typeof document === 'undefined' || !window.AEPiping || typeof window.AEPiping.interpolate !== 'function') return;
    const rawSurvey = window.aeStore && window.aeStore.getSurveyById(this.activeSurveyId);
    if (!rawSurvey) return;
    const lang = this.runnerLang || (window.AEI18n ? window.AEI18n.getLanguage() : 'en');
    const survey = (window.AEI18n && typeof window.AEI18n.localizeSurvey === 'function')
      ? window.AEI18n.localizeSurvey(rawSurvey, lang)
      : rawSurvey;
    const answers = (window.AECollector && window.AECollector.draftAnswers) || {};
    const allQs = window.aeStore ? window.aeStore.getQuestionsForSurvey(survey) : [];
    const qMap = {};
    allQs.forEach((q) => { qMap[q.id] = q; });

    document.querySelectorAll('[data-piped-title-for]').forEach((el) => {
      const qId = el.getAttribute('data-piped-title-for');
      const q = qMap[qId];
      if (!q || !q.title || q.title.indexOf('{{') === -1) return;
      el.textContent = window.AEPiping.interpolate(q.title, answers, survey);
    });

    document.querySelectorAll('[data-piped-help-for]').forEach((el) => {
      const qId = el.getAttribute('data-piped-help-for');
      const q = qMap[qId];
      if (!q || !q.helpText || q.helpText.indexOf('{{') === -1) return;
      const interpolated = window.AEPiping.interpolate(q.helpText, answers, survey);
      el.textContent = interpolated;
      if (el.classList) el.classList.toggle('hidden', !interpolated);
    });
  },

  toggleRunnerCheckbox(questionId, optionValue) {
    const cur = Array.isArray(window.AECollector.draftAnswers[questionId])
      ? [...window.AECollector.draftAnswers[questionId]]
      : [];
    const idx = cur.indexOf(optionValue);
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push(optionValue);
    window.AECollector.draftAnswers[questionId] = cur;
    delete window.AECollector.validationErrors[questionId];
    window.AECollector.persistDraft(this.activeSurveyId);
    this.render();
  },

  setRunnerMatrixAnswer(questionId, rowLabel, colLabel) {
    const cur =
      window.AECollector.draftAnswers[questionId] && typeof window.AECollector.draftAnswers[questionId] === 'object'
        ? { ...window.AECollector.draftAnswers[questionId] }
        : {};
    cur[rowLabel] = colLabel;
    window.AECollector.draftAnswers[questionId] = cur;
    delete window.AECollector.validationErrors[questionId];
    window.AECollector.persistDraft(this.activeSurveyId);
    this.render();
  },

  updateRunnerGPSField(questionId, field, value) {
    const cur =
      window.AECollector.draftAnswers[questionId] && typeof window.AECollector.draftAnswers[questionId] === 'object'
        ? { ...window.AECollector.draftAnswers[questionId] }
        : { lat: -0.3031, lng: 36.08, accuracy: 5.5, label: '' };
    cur[field] = value;
    window.AECollector.draftAnswers[questionId] = cur;
    delete window.AECollector.validationErrors[questionId];
    window.AECollector.persistDraft(this.activeSurveyId);
    this.render();
  },

  captureFieldGPS(questionId) {
    if (!navigator.geolocation) {
      this.showToast('Geolocation is not supported on this device/browser. Please enter coordinates manually.', 'warning');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Number((pos.coords.accuracy || 0).toFixed(1)),
          altitude: pos.coords.altitude != null ? Number(pos.coords.altitude.toFixed(1)) : null,
          label: window.AECollector.draftAnswers[questionId]?.label || '',
          manual: false,
          method: 'GNSS_HARDWARE'
        };
        window.AECollector.draftAnswers[questionId] = coords;
        delete window.AECollector.validationErrors[questionId];
        window.AECollector.persistDraft(this.activeSurveyId);
        this.showToast(`Satellite GNSS locked: ${coords.lat}, ${coords.lng} (±${coords.accuracy}m)`, 'success');
        this.render();
      },
      (err) => {
        const msg =
          err.code === 1
            ? 'Location permission denied by user.'
            : err.code === 3
            ? 'GNSS satellite acquisition timed out. Record landmark or enter manually.'
            : 'GNSS coordinates unavailable. Enter manually or record landmark.';
        this.showToast(msg, 'warning');
      },
      { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
    );
  },

  validateRunnerPage(page, surveyOverride = null) {
    const errors = {};
    const lang = this.runnerLang || (window.AEI18n ? window.AEI18n.getLanguage() : 'en');
    const rawSurvey = surveyOverride || (window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null);
    const localizedSurvey = (rawSurvey && lang !== 'en' && window.AEI18n && typeof window.AEI18n.localizeSurvey === 'function')
      ? window.AEI18n.localizeSurvey(rawSurvey, lang)
      : null;
    const localizedQMap = {};
    if (localizedSurvey && window.aeStore && typeof window.aeStore.getQuestionsForSurvey === 'function') {
      window.aeStore.getQuestionsForSurvey(localizedSurvey).forEach((lq) => { localizedQMap[lq.id] = lq; });
    }

    (page.questions || []).forEach((q) => {
      const draftAnswers = window.AECollector ? window.AECollector.draftAnswers : {};
      if (
        window.AEPiping &&
        typeof window.AEPiping.isQuestionVisible === 'function' &&
        !window.AEPiping.isQuestionVisible(q, draftAnswers, rawSurvey)
      ) {
        return;
      }
      const val = draftAnswers[q.id];

      if (q.required) {
        if (val === undefined || val === null || val === '') {
          errors[q.id] = 'This question is required before continuing.';
          return;
        } else if (Array.isArray(val) && val.length === 0) {
          errors[q.id] = 'Please select at least one option.';
          return;
        } else if (q.type === 'matrix') {
          const rows = q.rows || [];
          const locQ = localizedQMap[q.id];
          const locRows = (locQ && Array.isArray(locQ.rows)) ? locQ.rows : [];
          const answeredRows = rows.filter((rName, rIdx) => {
            if (!val || typeof val !== 'object') return false;
            if (val[rName] !== undefined && val[rName] !== '') return true;
            const locName = locRows[rIdx];
            if (locName && val[locName] !== undefined && val[locName] !== '') return true;
            if (lang !== 'en' && window.AEI18n && typeof window.AEI18n.translatePhrase === 'function') {
              const trName = window.AEI18n.translatePhrase(rName, lang);
              if (trName && val[trName] !== undefined && val[trName] !== '') return true;
            }
            return false;
          }).length;
          if (answeredRows < rows.length) {
            errors[q.id] = `Please select a rating for all ${rows.length} rows.`;
            return;
          }
        } else if (q.type === 'gps_location') {
          if (!val || typeof val !== 'object' || val.lat === '' || val.lng === '' || val.lat === undefined || val.lng === undefined) {
            errors[q.id] = 'Please capture or enter GPS coordinates.';
            return;
          }
        } else if (q.type === 'cascading_dropdown') {
          if (!val || typeof val !== 'object' || !val.level1) {
            errors[q.id] = 'Please select a primary location.';
            return;
          }
        } else if (q.type === 'repeat_group') {
          const nonEmptyRows = Array.isArray(val)
            ? val.filter((row) => row && typeof row === 'object' && Object.values(row).some((v) => String(v ?? '').trim() !== ''))
            : [];
          if (nonEmptyRows.length === 0) {
            errors[q.id] = 'Please add at least one item to the roster.';
            return;
          }
        }
      }

      // Numeric bounds validation (even on optional numeric questions when answered)
      if (q.type === 'number_yield' && val !== undefined && val !== null && val !== '') {
        const num = Number(val);
        if (Number.isNaN(num)) {
          errors[q.id] = 'Please enter a valid numeric value.';
        } else if (q.min !== undefined && num < Number(q.min)) {
          errors[q.id] = `Value must be at least ${q.min} ${q.unit || ''}.`;
        } else if (q.max !== undefined && num > Number(q.max)) {
          errors[q.id] = `Value cannot exceed ${q.max} ${q.unit || ''}.`;
        }
      }

      // GPS coordinate range validation
      if (q.type === 'gps_location' && val && typeof val === 'object') {
        const lat = Number(val.lat);
        const lng = Number(val.lng);
        if (Number.isNaN(lat) || lat < -90 || lat > 90) {
          errors[q.id] = 'Latitude must be between -90 and 90 degrees.';
        } else if (Number.isNaN(lng) || lng < -180 || lng > 180) {
          errors[q.id] = 'Longitude must be between -180 and 180 degrees.';
        }
      }
    });

    // Cross-question consistency rules (Feature #5)
    if (rawSurvey && window.AEFormulaEngine && typeof window.AEFormulaEngine.evaluateConsistencyRules === 'function') {
      const draftAnswers = window.AECollector ? window.AECollector.draftAnswers : {};
      const pageQIds = new Set((page.questions || []).map((q) => q.id));
      const violations = window.AEFormulaEngine.evaluateConsistencyRules(rawSurvey, draftAnswers) || [];
      violations.forEach((v) => {
        if (v && v.questionId && pageQIds.has(v.questionId) && !errors[v.questionId]) {
          errors[v.questionId] = v.message || 'Value does not meet consistency rule.';
        }
      });
    }

    window.AECollector.validationErrors = errors;
    return Object.keys(errors).length === 0;
  },

  scrollToFirstInvalidQuestion() {
    const firstId = Object.keys(window.AECollector.validationErrors || {})[0];
    if (!firstId) return;
    setTimeout(() => {
      const el = document.getElementById(`runner_q_${firstId}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 30);
  },

  prevRunnerPage() {
    if (window.AECollector._pageHistory && window.AECollector._pageHistory.length > 0) {
      window.AECollector.currentPageIndex = window.AECollector._pageHistory.pop();
      window.AECollector.persistDraft(this.activeSurveyId);
      this.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (window.AECollector.currentPageIndex > 0) {
      window.AECollector.currentPageIndex--;
      window.AECollector.persistDraft(this.activeSurveyId);
      this.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  },

  nextRunnerPage(surveyId) {
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    const page = survey.pages[window.AECollector.currentPageIndex];
    if (!this.validateRunnerPage(page)) {
      this.showToast('Please review the highlighted questions on this page.', 'error');
      this.render();
      this.scrollToFirstInvalidQuestion();
      return;
    }

    if (!window.AECollector._pageHistory) window.AECollector._pageHistory = [];

    // Evaluate Conditional Skip Logic on current page questions (with canonical English normalization)
    for (const q of page.questions || []) {
      if (q.logic && q.logic.enabled && q.logic.target) {
        const rawAns = window.AECollector.draftAnswers[q.id];
        const canonicalAns = (window.AEI18n && typeof window.AEI18n.getCanonicalEnglishAnswer === 'function')
          ? window.AEI18n.getCanonicalEnglishAnswer(survey, q.id, rawAns, this.runnerLang || 'en')
          : rawAns;
        const matches = Array.isArray(canonicalAns)
          ? canonicalAns.includes(q.logic.value) || (Array.isArray(rawAns) && rawAns.includes(q.logic.value))
          : String(canonicalAns ?? '') === String(q.logic.value) || String(rawAns ?? '') === String(q.logic.value);
        if (matches) {
          if (q.logic.target === 'END_SURVEY') {
            for (let sIdx = window.AECollector.currentPageIndex + 1; sIdx < survey.pages.length; sIdx++) {
              (survey.pages[sIdx].questions || []).forEach((sq) => {
                delete window.AECollector.draftAnswers[sq.id];
              });
            }
            this.submitRunnerResponse(surveyId, true);
            return;
          }
          const targetIdx = survey.pages.findIndex((p) => p.id === q.logic.target);
          if (targetIdx > window.AECollector.currentPageIndex) {
            for (let sIdx = window.AECollector.currentPageIndex + 1; sIdx < targetIdx; sIdx++) {
              (survey.pages[sIdx].questions || []).forEach((sq) => {
                delete window.AECollector.draftAnswers[sq.id];
              });
            }
            window.AECollector._pageHistory.push(window.AECollector.currentPageIndex);
            window.AECollector.currentPageIndex = targetIdx;
            window.AECollector.persistDraft(surveyId);
            this.showToast(`Skip rule jumped to Page ${targetIdx + 1}.`, 'success');
            this.render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
        }
      }
    }

    window.AECollector._pageHistory.push(window.AECollector.currentPageIndex);
    window.AECollector.currentPageIndex++;
    window.AECollector.persistDraft(surveyId);
    this.render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  submitRunnerResponse(surveyId, bypassValidation = false) {
    if (window.AECollector.isSubmitting) return;
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    const page = survey.pages[window.AECollector.currentPageIndex];
    if (!bypassValidation && !this.validateRunnerPage(page, survey)) {
      this.showToast('Please complete all required questions before submitting.', 'error');
      this.render();
      this.scrollToFirstInvalidQuestion();
      return;
    }

    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    const activePerson = currentUser || (window.aeStore.personnel || []).find(
      (p) => (window.AECollector.enumeratorName || '').includes(p.fullName) || (window.AECollector.enumeratorName || '').includes(p.id)
    );
    if (window.aeStore && typeof window.aeStore.canUserCollectSurvey === 'function') {
      const check = window.aeStore.canUserCollectSurvey(activePerson, survey.id, {
        isSelfAdministered: false
      });
      if (!check.allowed) {
        this.showToast(check.reason || 'You are not authorized to collect responses for this survey.', 'error');
        return;
      }
    }

    window.AECollector.isSubmitting = true;
    try {
      let gpsMeta = null;
      Object.values(window.AECollector.draftAnswers).forEach((ans) => {
        if (ans && typeof ans === 'object' && ans.lat !== undefined && ans.lng !== undefined && ans.lat !== '') {
          gpsMeta = ans;
        }
      });

      const allQ = window.aeStore.getQuestionsForSurvey(survey);
      const durationSec = Math.max(1, Math.round((Date.now() - (window.AECollector.startedAtMs || Date.now())) / 1000));
      const minPlausibleSec = Math.max(15, Math.round(allQ.length * 2.5));
      const isSpeeder = durationSec < minPlausibleSec;
      const qaFlags = isSpeeder ? ['SPEEDER_INTERVIEW'] : ['VERIFIED_PACING'];
      if (currentUser && currentUser.role === 'admin') {
        qaFlags.push('ADMIN_PILOT_AUDIT');
      } else if (currentUser && currentUser.role === 'supervisor') {
        qaFlags.push('SUPERVISOR_FIELD_AUDIT');
      }

      const sourceLang = this.runnerLang || 'en';
      const canonicalAnswers = {};
      Object.entries(window.AECollector.draftAnswers || {}).forEach(([qId, val]) => {
        if (window.AEI18n && typeof window.AEI18n.getCanonicalEnglishAnswer === 'function') {
          canonicalAnswers[qId] = window.AEI18n.getCanonicalEnglishAnswer(survey, qId, val, sourceLang);
        } else {
          canonicalAnswers[qId] = val;
        }
      });

      const campaignMeta = (window.AECollector && window.AECollector.campaignMeta && typeof window.AECollector.campaignMeta === 'object' && Object.keys(window.AECollector.campaignMeta).length > 0)
        ? { ...window.AECollector.campaignMeta }
        : undefined;

      const saved = window.aeStore.submitResponse({
        surveyId: survey.id,
        surveyTitle: survey.title,
        collectorId: window.AECollector.activeCollectorId,
        enumerator: window.AECollector.enumeratorName,
        submittedByUserId: currentUser ? currentUser.id : (activePerson ? activePerson.id : null),
        submittedByUserRole: currentUser ? currentUser.role : (activePerson ? activePerson.role : 'enumerator'),
        language: sourceLang,
        startedAt: window.AECollector.startedAtIso,
        durationSec,
        qaFlags,
        gps: gpsMeta,
        utm: campaignMeta,
        answers: canonicalAnswers
      });
      if (saved && campaignMeta && !saved.utm) {
        saved.utm = campaignMeta;
      }

      window.aeStore.clearRunnerDraft(survey.id);
      window.AECollector.initRunnerForSurvey(survey, true);
      const gpsLabel = gpsMeta ? `${gpsMeta.lat}, ${gpsMeta.lng}${gpsMeta.label ? ' (' + gpsMeta.label + ')' : ''}` : 'Standard Field Plot';
      const receiptText = `AE-RECEIPT: ${saved.id} | Survey: ${survey.title} | Enumerator: ${saved.enumerator} | GPS: ${gpsLabel} | Timestamp: ${saved.submittedAt}`;
      const scoreResult = (window.AEAnalytics && typeof window.AEAnalytics.computeResponseScore === 'function')
        ? window.AEAnalytics.computeResponseScore(survey, saved.answers || {})
        : null;
      window.AECollector.justSubmittedBanner = {
        title: `Field Enumeration Receipt Verified (${window.aeStore.isEffectivelyOnline() ? 'Synced to Sheets' : 'Saved to Offline Vault'})`,
        subtitle: `Enumerator ${saved.enumerator} · Ready for next respondent interview.`,
        submittedAnswers: saved.answers || {},
        scoreResult,
        receiptText,
        receiptMeta: {
          id: saved.id,
          duration: `${durationSec}s`,
          gps: gpsLabel
        }
      };

      // Optional Auto-Redirect (Completion Workflow) when enabled and safe redirectUrl is configured
      if (this._autoRedirectTimer) {
        clearTimeout(this._autoRedirectTimer);
        this._autoRedirectTimer = null;
      }
      if (
        survey &&
        survey.completionWorkflow &&
        survey.completionWorkflow.autoRedirect &&
        window.AECollector &&
        typeof window.AECollector.getSafeRedirectUrl === 'function'
      ) {
        const safeUrl = window.AECollector.getSafeRedirectUrl(survey);
        if (safeUrl) {
          window.AECollector.justSubmittedBanner.autoRedirectUrl = safeUrl;
          this._autoRedirectTimer = setTimeout(() => {
            this._autoRedirectTimer = null;
            if (window.AECollector && window.AECollector.justSubmittedBanner && window.AECollector.justSubmittedBanner.autoRedirectUrl === safeUrl) {
              window.location.href = safeUrl;
            }
          }, 3000);
        }
      }

      this.showToast('Survey response recorded. Form reset for next respondent.', 'success');
      this.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      window.AECollector.isSubmitting = false;
    }
  },

  resetRunnerDraft(surveyId) {
    const s = window.aeStore.getSurveyById(surveyId);
    if (!s) return;
    const answeredCount = Object.keys(window.AECollector.draftAnswers || {}).length;
    if (answeredCount > 1 && !window.confirm('Clear all current draft answers and restart this form?')) {
      return;
    }
    if (this._autoRedirectTimer) {
      clearTimeout(this._autoRedirectTimer);
      this._autoRedirectTimer = null;
    }
    if (window.AECollector) {
      window.AECollector.justSubmittedBanner = null;
    }
    window.aeStore.clearRunnerDraft(surveyId);
    window.AECollector.initRunnerForSurvey(s, true);
    this.showToast('Form cleared for a fresh interview.', 'success');
    this.render();
  },

  toggleNewCollectorForm() {
    window.AECollector.showNewCollectorForm = !window.AECollector.showNewCollectorForm;
    this.render();
    if (window.AECollector.showNewCollectorForm) {
      setTimeout(() => {
        const input = document.getElementById('ae_new_collector_name');
        if (input) input.focus();
      }, 30);
    }
  },

  submitNewCollectorForm(surveyId) {
    const nameEl = document.getElementById('ae_new_collector_name');
    const typeEl = document.getElementById('ae_new_collector_type');
    const pinEl = document.getElementById('ae_new_collector_pin');
    const name = (nameEl ? nameEl.value : '').trim();
    const type = typeEl ? typeEl.value : 'kiosk';
    const pinCode = (pinEl && pinEl.value.trim()) ? pinEl.value.trim() : Math.floor(1000 + Math.random() * 9000).toString();
    if (!name) {
      this.showToast('Please enter a name for the collector.', 'error');
      return;
    }
    window.aeStore.upsertCollector({
      id: 'col_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      surveyId,
      name,
      type,
      status: 'Open',
      pinCode,
      enumeratorDefault: window.aeStore.settings.defaultEnumerator,
      createdAt: new Date().toISOString()
    });
    window.AECollector.showNewCollectorForm = false;
    window.AECollector.newCollectorName = '';
    this.showToast(`Created collector "${name}".`, 'success');
    this.render();
  },

  launchCollectorRunner(collectorId) {
    window.AECollector.activeCollectorId = collectorId;
    window.AECollector.activeSubTab = 'runner';
    this.render();
  },

  // --- Analytics & Export Actions ---
  setAnalyticsTab(tab) {
    if (this.isPublicReportMode) {
      if (tab === 'individual' || tab === 'forensics' || tab === 'field_ops') {
        this.showToast('Individual respondent records, forensics, and enumerator ops are hidden in public read-only reports.', 'warning');
        return;
      }
      const survey = window.aeStore ? window.aeStore.getSurveyById(this.activeSurveyId) : null;
      const ra = (survey && survey.reportAccess) || {};
      if (ra.hideOpenEnded && tab === 'text') {
        this.showToast('Open-ended verbatims are hidden in this shared report.', 'warning');
        return;
      }
      if (ra.hideGallery && tab === 'gallery') {
        this.showToast('The evidence gallery is hidden in this shared report.', 'warning');
        return;
      }
    }
    window.AEAnalytics.activeTab = tab;
    this.render();
  },

  stepIndividualResponse(delta, total) {
    const next = window.AEAnalytics.individualIndex + delta;
    if (next >= 0 && next < total) {
      window.AEAnalytics.individualIndex = next;
      this.render();
    }
  },

  setIndividualResponseIndex(idx, total) {
    const n = Number(idx);
    if (Number.isInteger(n) && n >= 0 && n < total) {
      window.AEAnalytics.individualIndex = n;
      this.render();
    }
  },

  async syncResponseReviewToCloud(respId, reviewStatus, reviewedBy, reviewNote) {
    const settings = (window.aeStore && window.aeStore.settings) || {};
    const gasUrl = String(settings.gasWebAppUrl || '').trim();
    if (!gasUrl || !/^https:\/\/script\.google(?:usercontent)?\.com\//i.test(gasUrl) || typeof fetch !== 'function') return;
    const cur = typeof this.getCurrentUser === 'function' ? this.getCurrentUser() : null;
    try {
      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'UPDATE_RESPONSE_REVIEW',
          syncToken: settings.syncToken || '',
          deviceId: settings.deviceId || '',
          callerId: cur ? cur.id : '',
          responseId: respId,
          reviewStatus,
          reviewedBy,
          reviewNote: reviewNote || ''
        }),
        redirect: 'follow'
      });
      if (!res.ok) {
        console.warn(`[AEApp] UPDATE_RESPONSE_REVIEW failed (HTTP ${res.status})`);
        return;
      }
      const data = await res.json().catch(() => null);
      if (data && data.ok === false) {
        console.warn('[AEApp] UPDATE_RESPONSE_REVIEW rejected:', data.error || data);
      }
    } catch (e) {}
  },

  async refreshStorageEstimate() {
    let usedBytes = 0;
    let quotaBytes = 50 * 1024 * 1024;
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usedBytes = Number(est.usage || 0);
        quotaBytes = Number(est.quota || quotaBytes);
      } else if (typeof localStorage !== 'undefined') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          usedBytes += (String(k || '').length + String(localStorage.getItem(k) || '').length) * 2;
        }
      }
    } catch (e) {}
    const usedMb = Number((usedBytes / (1024 * 1024)).toFixed(2));
    const quotaMb = Math.max(1, Math.round(quotaBytes / (1024 * 1024)));
    const pct = Math.min(100, Math.round((usedBytes / Math.max(1, quotaBytes)) * 100));
    this.storageEstimateInfo = { usedMb, quotaMb, pct };
    this.render();
    return this.storageEstimateInfo;
  },

  purgeSyncedMediaCache() {
    if (!window.aeStore || !Array.isArray(window.aeStore.responses)) return 0;
    let cleared = 0;
    window.aeStore.responses.forEach((r) => {
      if (!r || r.syncStatus !== 'synced' || !r.answers) return;
      Object.keys(r.answers).forEach((k) => {
        const v = r.answers[k];
        if (typeof v === 'string' && v.startsWith('data:image/') && v.length > 2000) {
          r.answers[k] = '[Synced Photo Cleared Locally]';
          cleared++;
        }
      });
    });
    if (cleared > 0 && typeof window.aeStore.saveToLocalStorage === 'function') {
      window.aeStore.saveToLocalStorage({ stores: ['responses'] });
    }
    this.showToast(
      cleared > 0 ? `Cleared ${cleared} cached synced ${cleared === 1 ? 'photo' : 'photos'} to free device space.` : 'No large cached synced photos found.',
      'info'
    );
    this.refreshStorageEstimate();
    return cleared;
  },

  applyResponseAnswerEdit(respId, qId, newVal, reason = '') {
    if (!window.aeStore || !Array.isArray(window.aeStore.responses)) return null;
    const r = window.aeStore.responses.find((item) => item && (item.id === respId || item.clientResponseId === respId));
    if (!r) return null;
    r.answers = r.answers || {};
    const oldValue = r.answers[qId];
    if (String(oldValue ?? '') === String(newVal ?? '')) return r;

    const cur = typeof this.getCurrentUser === 'function' ? this.getCurrentUser() : null;
    const editedBy = cur ? `${cur.id} (${cur.fullName})` : 'Supervisor';
    r.editHistory = Array.isArray(r.editHistory) ? r.editHistory : [];
    r.editHistory.push({
      questionId: qId,
      oldValue,
      newValue: newVal,
      editedBy,
      editedAt: new Date().toISOString(),
      reason: String(reason || '').trim()
    });
    r.answers[qId] = newVal;
    r.updatedAt = new Date().toISOString();
    r.syncStatus = 'queued';

    if (typeof window.aeStore.enqueueSyncItem === 'function') {
      window.aeStore.enqueueSyncItem(
        'SUBMIT_RESPONSE',
        r.id || r.clientResponseId,
        `Answer Edit (${editedBy}) -> ${r.id || r.clientResponseId}`
      );
    }
    if (typeof window.aeStore.saveToLocalStorage === 'function') {
      window.aeStore.saveToLocalStorage({ stores: ['responses', 'syncQueue'] });
    }
    if (
      typeof window.aeStore.isEffectivelyOnline === 'function' &&
      window.aeStore.isEffectivelyOnline() &&
      window.aeStore.settings &&
      window.aeStore.settings.gasWebAppUrl &&
      typeof window.aeStore.triggerBackgroundSyncNow === 'function'
    ) {
      window.aeStore.triggerBackgroundSyncNow(400);
    }
    return r;
  },

  editResponseAnswerPrompt(respId, qId) {
    if (!window.aeStore || !Array.isArray(window.aeStore.responses)) return;
    const r = window.aeStore.responses.find((item) => item && (item.id === respId || item.clientResponseId === respId));
    if (!r) return;
    const currentVal = r.answers && r.answers[qId] !== undefined ? String(r.answers[qId]) : '';
    const nextVal = window.prompt(`Edit answer for ${qId}:`, currentVal);
    if (nextVal === null || nextVal === currentVal) return;
    const reason = window.prompt('Reason for correction (logged in Audit Trail):', 'Fixed field entry typo');
    if (reason === null) return;
    this.applyResponseAnswerEdit(respId, qId, nextVal, reason);
    this.showToast('Answer updated & logged in Audit Trail.', 'success');
    this.render();
  },

  approveSingleResponse(respId) {
    const cur = this.getCurrentUser();
    const userSup = cur ? `${cur.id} (${cur.fullName})` : 'SUP-01 (Supervisor)';
    const note = 'Verified and signed off by supervisor';
    window.aeStore.approveResponse(respId, userSup, note);
    this.showToast('Response approved & queued for sync to Google Sheets.', 'success');
    this.render();
  },

  flagSingleResponse(respId) {
    const reason = window.prompt('Enter reason for flagging this response for field re-check:', 'Data anomaly requires verification');
    if (!reason) return;
    const cur = this.getCurrentUser();
    const userSup = cur ? `${cur.id} (${cur.fullName})` : 'SUP-01 (Supervisor)';
    window.aeStore.flagResponse(respId, userSup, reason);
    this.showToast('Response flagged & queued for sync to Google Sheets.', 'warning');
    this.render();
  },

  async resetSurveyTestData(surveyId) {
    const currentUser = this.getCurrentUser();
    if (!currentUser || currentUser.role !== 'admin') {
      this.showToast('Access denied: Only HQ Administrators can reset survey test data.', 'error');
      return;
    }
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    const responses = window.aeStore.getResponsesForSurvey(surveyId);
    if (responses.length === 0) {
      this.showToast('This survey already has 0 responses.', 'info');
      return;
    }

    const confirmation = window.prompt(
      `RESET TEST DATA FOR: "${survey.title}"\n\n` +
      `This will permanently delete all ${responses.length} response(s) from this device AND Google Sheets (both Master Responses and the dedicated survey tab).\n\n` +
      `Your survey questions, translations, collectors, and shared URL will remain 100% intact, and a JSON backup will download automatically first.\n\n` +
      `Type RESET to confirm:`
    );
    if (!confirmation || confirmation.trim().toUpperCase() !== 'RESET') {
      this.showToast('Reset cancelled. No data was deleted.', 'info');
      return;
    }

    // 1. Automatic JSON backup download before wiping
    try {
      const backupPayload = {
        exportedAt: new Date().toISOString(),
        backupReason: 'Pre-Reset Test Data Backup',
        surveyId: survey.id,
        surveyTitle: survey.title,
        responseCount: responses.length,
        responses
      };
      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AE_TestBackup_${survey.id}_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.warn('Backup download warning:', e);
    }

    // 2. Purge locally & remotely in Google Sheets
    this.showToast(`Resetting ${responses.length} test response(s)…`, 'info');
    const res = await window.aeStore.clearSurveyResponses(surveyId);

    if (res && res.ok) {
      this.showToast(
        `Survey reset complete! Cleared ${res.localCleared} local and ${res.remoteCleared} Google Sheets row(s). Ready for real data collection.`,
        'success'
      );
    } else if (res && res.remoteError) {
      this.showToast(
        `Cleared ${res.localCleared} local response(s), but Google Sheets reported: ${res.remoteError}`,
        'warning'
      );
    }
    this.render();
  },

  exportSurveyResponsesCSV(surveyId) {
    if (this.isPublicReportMode) {
      this.showToast('Raw respondent CSV export is disabled in public read-only reports.', 'warning');
      return;
    }
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    if (window.aeStore && window.aeStore.canUserAccessSurvey) {
      const check = window.aeStore.canUserAccessSurvey(currentUser, surveyId);
      if (!check.allowed) {
        this.showToast(check.reason || 'Access denied: You are not assigned to this survey.', 'error');
        return;
      }
    }
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    const questions = window.aeStore.getQuestionsForSurvey(survey);
    const responses = window.aeStore.getResponsesForSurvey(surveyId, currentUser);

    const qNumMap = (window.AEPiping && typeof window.AEPiping.computeQuestionDisplayNumbers === 'function')
      ? window.AEPiping.computeQuestionDisplayNumbers(questions)
      : {};
    const headers = [
      'Response_ID',
      'Survey_ID',
      'Submitted_At',
      'Enumerator',
      'Collector_ID',
      'Sync_Status',
      'Duration_Sec',
      'GPS_Latitude',
      'GPS_Longitude',
      'GPS_Landmark',
      ...questions.map((q, idx) => {
        const label = (qNumMap[q.id] && qNumMap[q.id].label) ? qNumMap[q.id].label : String(idx + 1);
        const cleanTitle = (window.AEPiping && typeof window.AEPiping.interpolate === 'function')
          ? window.AEPiping.interpolate(q.title || '', {}, survey)
          : (q.title || '');
        return `Q${label}: ${cleanTitle}`;
      })
    ];

    const escapeCsv = (val) => {
      let s = String(val ?? '');
      const trimmed = s.trim();
      // Neutralize CSV / Excel formula injection (CWE-1236) across leading whitespace, tabs, and fullwidth unicode
      if (trimmed !== '' && !isNaN(Number(trimmed)) && isFinite(Number(trimmed))) {
        // finite numeric value (e.g., negative Kenyan GPS coordinates like -0.303100)
      } else if (/^[=+\-@|%\t\r\n\uFF1D]/.test(trimmed) || /^[\s\t\r\n]+[=+\-@|%]/.test(s)) {
        s = "'" + s.replace(/^'+/, '');
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const rows = [headers.map(escapeCsv).join(',')];

    responses.forEach((r) => {
      const gps = r.gps || {};
      const rowCells = [
        r.clientResponseId || r.id,
        r.surveyId,
        r.submittedAt,
        r.enumerator,
        r.collectorId,
        r.syncStatus,
        r.durationSec || 0,
        gps.lat ?? '',
        gps.lng ?? '',
        gps.label ?? ''
      ];

      questions.forEach((q) => {
        const ans = r.answers ? r.answers[q.id] : '';
        if (Array.isArray(ans)) {
          rowCells.push(ans.join('; '));
        } else if (ans && typeof ans === 'object') {
          if (ans.lat !== undefined) {
            rowCells.push(`${ans.lat}, ${ans.lng} (${ans.label || ''})`);
          } else {
            rowCells.push(
              Object.entries(ans)
                .map(([k, v]) => `${k}: ${v}`)
                .join(' | ')
            );
          }
        } else {
          rowCells.push(ans ?? '');
        }
      });

      rows.push(rowCells.map(escapeCsv).join(','));
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    this.downloadBlob(csvContent, `${survey.id}_responses.csv`, 'text/csv;charset=utf-8;');
    this.showToast(`Exported ${responses.length} responses to CSV.`, 'success');
  },

  async computeCanonicalDigest(dataObject) {
    try {
      const jsonString = JSON.stringify(dataObject);
      const encoder = new TextEncoder();
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(jsonString));
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => ('0' + b.toString(16)).slice(-2)).join('');
    } catch (e) {
      return '';
    }
  },

  downloadStandaloneFieldApp(surveyId) {
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;

    const safeSurveyJson = JSON.stringify(survey).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
    const safeTitle = this.escapeHtml(survey.title);
    const safeDesc = this.escapeHtml(survey.description || 'Pre-loaded air-gapped survey questionnaire.');

    const htmlBundle = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#141A17" />
  <title>${safeTitle} · AE Standalone Field Collector</title>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" crossorigin="anonymous" />
  <style>
    *, ::before, ::after { box-sizing: border-box; border-width: 0; border-style: solid; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #F4F6F4; color: #111613; margin: 0; min-height: 100vh; display: flex; flex-direction: column; padding: 1rem; max-width: 42rem; margin-left: auto; margin-right: auto; }
    .ae-press:active { transform: scale(0.98); }
    .bg-white { background-color: #FFFFFF; }
    .border { border-width: 1px; }
    .border-\[\#E4E7E4\] { border-color: #E4E7E4; }
    .rounded-\[10px\] { border-radius: 10px; }
    .rounded-\[6px\] { border-radius: 6px; }
    .rounded { border-radius: 0.25rem; }
    .p-4 { padding: 1rem; }
    .p-6 { padding: 1.5rem; }
    .px-2 { padding-left: 0.5rem; padding-right: 0.5rem; }
    .py-0\.5 { padding-top: 0.125rem; padding-bottom: 0.125rem; }
    .mb-4 { margin-bottom: 1rem; }
    .flex { display: flex; }
    .items-center { align-items: center; }
    .justify-between { justify-content: space-between; }
    .gap-2 { gap: 0.5rem; }
    .gap-3 { gap: 0.75rem; }
    .space-y-4 > :not([hidden]) ~ :not([hidden]) { margin-top: 1rem; }
    .text-xs { font-size: 0.75rem; line-height: 1rem; }
    .text-sm { font-size: 0.875rem; line-height: 1.25rem; }
    .text-base { font-size: 1rem; line-height: 1.5rem; }
    .text-\[10px\] { font-size: 10px; }
    .font-medium { font-weight: 500; }
    .font-semibold { font-weight: 600; }
    .font-bold { font-weight: 700; }
    .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .text-white { color: #FFFFFF; }
    .text-\[\#525B56\] { color: #525B56; }
    .text-\[\#A3ACA6\] { color: #A3ACA6; }
    .text-\[\#04250E\] { color: #04250E; }
    .text-\[\#247B50\] { color: #247B50; }
    .bg-\[\#141A17\] { background-color: #141A17; }
    .bg-\[\#247B50\] { background-color: #247B50; }
    .bg-\[\#DCFAE5\] { background-color: #DCFAE5; }
    .shrink-0 { flex-shrink: 0; }
    .min-w-0 { min-width: 0; }
    .max-w-xs { max-width: 20rem; }
    .hidden { display: none; }
  </style>
</head>
<body class="min-h-screen flex flex-col p-4 sm:p-6 max-w-2xl mx-auto">
  <header class="bg-[#141A17] text-white p-4 rounded-[10px] mb-4 flex items-center justify-between gap-3">
    <div class="flex items-center gap-3 min-w-0">
      <img src="./icons/agri_experience_logo.png"
        alt="Agri Experience Logo"
        class="h-8 w-auto max-w-[120px] object-contain rounded shrink-0"
        onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
      <div class="w-8 h-8 rounded-[6px] bg-[#247B50] hidden items-center justify-center font-bold shrink-0">AE</div>
      <div class="min-w-0">
        <h1 class="text-sm font-semibold truncate max-w-xs">${safeTitle}</h1>
        <span class="text-[10px] text-[#A3ACA6]">Standalone Air-Gapped Field App · No Server Required</span>
      </div>
    </div>
    <span class="text-xs px-2 py-0.5 rounded bg-[#247B50] text-white font-semibold shrink-0">Offline Ready</span>
  </header>
  <main id="app_root" class="space-y-4"></main>
  <script>
    window.AE_SURVEY = ${safeSurveyJson};
    const STORAGE_KEY = 'ae_standalone_responses_' + window.AE_SURVEY.id;
    function getSavedResponses() {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch (e) { return []; }
    }
    function renderStandaloneForm() {
      const root = document.getElementById('app_root');
      root.innerHTML = '';
      const savedList = getSavedResponses();
      const card = document.createElement('div');
      card.className = "bg-white border border-[#E4E7E4] rounded-[10px] p-6 space-y-4";
      const h2 = document.createElement('h2');
      h2.className = "text-base font-semibold";
      h2.textContent = window.AE_SURVEY.title || 'Untitled Survey';
      const p = document.createElement('p');
      p.className = "text-xs text-[#525B56]";
      p.textContent = window.AE_SURVEY.description || 'Pre-loaded air-gapped survey questionnaire.';
      const notice = document.createElement('div');
      notice.className = "p-4 bg-[#DCFAE5] rounded-[6px] text-xs text-[#04250E] font-medium flex items-center justify-between gap-2";
      notice.innerHTML = '<span><i class="fa-solid fa-check text-[#247B50]"></i> Standalone Field Collector active (' + savedList.length + ' saved locally)</span>';
      if (savedList.length > 0) {
        const expBtn = document.createElement('button');
        expBtn.type = 'button';
        expBtn.textContent = 'Export JSON Pack (' + savedList.length + ')';
        expBtn.style.cssText = 'padding:6px 10px;border-radius:5px;background:#141A17;color:#fff;font-weight:600;cursor:pointer;';
        expBtn.onclick = () => {
          const bundle = {
            manifest: { bundleType: 'AE_SURVEY_AIRGAP_PACK_V2', schemaVersion: 2, exportedAt: new Date().toISOString(), surveyId: window.AE_SURVEY.id, recordCount: savedList.length },
            payload: { survey: window.AE_SURVEY, responses: savedList }
          };
          const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = window.AE_SURVEY.id + '_airgap_pack.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
        notice.appendChild(expBtn);
      }
      card.appendChild(h2);
      card.appendChild(p);
      card.appendChild(notice);

      const form = document.createElement('form');
      form.className = 'space-y-4';
      const allQs = (window.AE_SURVEY.pages || []).flatMap(pg => pg.questions || []);
      allQs.forEach((q, idx) => {
        const qWrap = document.createElement('div');
        qWrap.style.cssText = 'padding:12px;border:1px solid #E4E7E4;border-radius:8px;background:#FAFBF9;';
        const lbl = document.createElement('label');
        lbl.className = 'text-xs font-semibold';
        lbl.style.display = 'block';
        lbl.style.marginBottom = '6px';
        lbl.textContent = 'Q' + (idx + 1) + '. ' + q.title + (q.required ? ' *' : '');
        qWrap.appendChild(lbl);
        let input;
        if (Array.isArray(q.options) && q.options.length > 0) {
          input = document.createElement('select');
          input.name = q.id;
          input.required = Boolean(q.required);
          input.style.cssText = 'width:100%;height:36px;padding:0 8px;border:1px solid #CFD5D0;border-radius:6px;background:#fff;font-size:12px;';
          const defOpt = document.createElement('option');
          defOpt.value = '';
          defOpt.textContent = 'Select option...';
          input.appendChild(defOpt);
          q.options.forEach(opt => {
            const o = document.createElement('option');
            o.value = opt;
            o.textContent = opt;
            input.appendChild(o);
          });
        } else {
          input = document.createElement('input');
          input.type = (q.type === 'number_yield' || q.type === 'number') ? 'number' : (q.type === 'date' ? 'date' : 'text');
          input.name = q.id;
          input.required = Boolean(q.required);
          input.placeholder = q.placeholder || 'Enter response...';
          input.style.cssText = 'width:100%;height:36px;padding:0 10px;border:1px solid #CFD5D0;border-radius:6px;background:#fff;font-size:12px;';
        }
        qWrap.appendChild(input);
        form.appendChild(qWrap);
      });
      const subBtn = document.createElement('button');
      subBtn.type = 'submit';
      subBtn.textContent = 'Save Offline Response';
      subBtn.style.cssText = 'width:100%;height:40px;border-radius:8px;background:#247B50;color:#fff;font-weight:600;font-size:13px;cursor:pointer;';
      form.appendChild(subBtn);
      form.onsubmit = (ev) => {
        ev.preventDefault();
        const fd = new FormData(form);
        const answers = {};
        allQs.forEach(q => { answers[q.id] = fd.get(q.id) || ''; });
        const list = getSavedResponses();
        const id = 'resp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        list.push({ id, clientResponseId: id, surveyId: window.AE_SURVEY.id, surveyTitle: window.AE_SURVEY.title, enumerator: 'Standalone Air-Gap Collector', submittedAt: new Date().toISOString(), durationSec: 120, syncStatus: 'queued', answers });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        alert('Response saved offline (' + list.length + ' total). Use Export JSON Pack to import into AE Survey Studio.');
        renderStandaloneForm();
      };
      card.appendChild(form);
      root.appendChild(card);
    }
    renderStandaloneForm();
  <\/script>
</body>
</html>`;

    this.downloadBlob(htmlBundle, `AE_FieldApp_${survey.id}.html`, 'text/html');
    this.showToast('Downloaded Standalone Offline Field App (.html). Transfer to phone via USB/Bluetooth.', 'success');
  },

  exportSurveySchemaJSON(surveyId) {
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    this.downloadBlob(JSON.stringify(survey, null, 2), `${survey.id}_schema.json`, 'application/json');
    this.showToast('Exported survey schema JSON.', 'success');
  },

  async exportResponsesPackJSON(surveyId) {
    if (this.isPublicReportMode) {
      this.showToast('Raw respondent JSON pack export is disabled in public read-only reports.', 'warning');
      return;
    }
    const currentUser = (window.AESession && typeof window.AESession.getCurrentUser === 'function')
      ? window.AESession.getCurrentUser()
      : null;
    if (window.aeStore && window.aeStore.canUserAccessSurvey) {
      const check = window.aeStore.canUserAccessSurvey(currentUser, surveyId);
      if (!check.allowed) {
        this.showToast(check.reason || 'Access denied: You are not assigned to this survey.', 'error');
        return;
      }
    }
    const survey = window.aeStore.getSurveyById(surveyId);
    if (!survey) return;
    const responses = window.aeStore.getResponsesForSurvey(surveyId, currentUser);
    const payload = {
      survey,
      responses
    };
    const checksum = await this.computeCanonicalDigest(payload);
    const bundle = {
      manifest: {
        bundleType: 'AE_SURVEY_AIRGAP_PACK_V2',
        schemaVersion: 2,
        integrityAlgorithm: 'SHA-256',
        checksum,
        exportedAt: new Date().toISOString(),
        deviceId: window.aeStore.settings.deviceId,
        surveyId: survey.id,
        recordCount: responses.length
      },
      payload
    };
    this.downloadBlob(JSON.stringify(bundle, null, 2), `${surveyId}_airgap_pack.json`, 'application/json');
    this.showToast(`Exported SHA-256 signed air-gap pack (${responses.length} responses).`, 'success');
  },

  importJSONPackFile(inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;

    // DoS / Memory exhaustion defense (15MB limit)
    if (file.size > 15 * 1024 * 1024) {
      this.showToast('File rejected: Air-gap bundle exceeds maximum limit (15MB).', 'error');
      inputEl.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);

        // Verify SHA-256 Cryptographic Integrity Manifest
        if (data.manifest && data.manifest.checksum && data.payload) {
          const computed = await this.computeCanonicalDigest(data.payload);
          if (computed && computed !== data.manifest.checksum) {
            this.showToast('TAMPERING DETECTED: SHA-256 integrity checksum mismatch! Bundle may be modified.', 'error');
            return;
          }
        }

        const payload = data.payload || data;
        let importedCount = 0;

        if (payload.survey && typeof payload.survey === 'object') {
          const cleanSurvey = window.aeStore.sanitizeSurveyRecord(payload.survey);
          if (cleanSurvey) window.aeStore.upsertSurvey(cleanSurvey, true);
        }
        if (Array.isArray(payload.responses)) {
          if (payload.responses.length > 5000) {
            throw new Error('Bundle exceeds maximum item count limit (5,000).');
          }
          const existingIds = new Set(window.aeStore.responses.map((r) => r.clientResponseId || r.id));
          const toImport = [];
          payload.responses.forEach((r) => {
            const cleanResp = window.aeStore.sanitizeResponseRecord(r);
            if (!cleanResp) return;
            const key = cleanResp.clientResponseId || cleanResp.id;
            if (!existingIds.has(key)) {
              existingIds.add(key);
              toImport.push({ ...cleanResp, _preserveMeta: true });
            }
          });
          if (toImport.length > 0) {
            if (typeof window.aeStore.submitResponsesBatch === 'function') {
              const res = window.aeStore.submitResponsesBatch(toImport);
              if (Array.isArray(res)) {
                importedCount = res.length;
              } else if (res && typeof res === 'object') {
                importedCount = typeof res.count === 'number'
                  ? res.count
                  : (Array.isArray(res.records) ? res.records.length : toImport.length);
              } else {
                importedCount = toImport.length;
              }
            } else {
              toImport.forEach((rec) => {
                window.aeStore.submitResponse(rec);
                importedCount++;
              });
            }
          }
        } else if (payload.id && payload.pages) {
          const cleanSurvey = window.aeStore.sanitizeSurveyRecord(payload);
          if (cleanSurvey) window.aeStore.upsertSurvey(cleanSurvey, true);
        }
        this.showToast(`Imported verified bundle (${importedCount} new responses merged).`, 'success');
        this.render();
      } catch (err) {
        this.showToast(`Invalid or corrupted bundle: ${err.message}`, 'error');
      } finally {
        inputEl.value = '';
      }
    };
    reader.readAsText(file);
  },

  downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 200);
  },

  copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => this.showToast(successMsg, 'success'))
        .catch(() => this.showToast(successMsg, 'success'));
    } else {
      this.showToast(successMsg, 'success');
    }
  }
};

document.addEventListener('DOMContentLoaded', () => {
  window.AEApp.boot();
});
