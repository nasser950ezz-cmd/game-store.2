/* Storefront UI: orders and payment state are read from the server only. */
const STORAGE_KEYS = {
    SETTINGS: "game_topup_settings_v1",
    LAST_PLAYER: "game_topup_last_player_v1",
    CATALOG: "game_topup_catalog_v1",
    DEV_UNLOCKED: "game_topup_dev_unlocked_v1"
};


const DEFAULT_SETTINGS = {
    darkMode: true,
    accentId: "blue",
    showImages: true,
    showBadges: true,
    cardDensity: "comfortable",
    currency: "ج.م",
    soundAlert: true,
    rememberPlayer: true
};

const DEFAULT_GAMES = [
    { id: "pubg", name: "PUBG Mobile", currency: "UC", inputLabel: "Player ID (معرف اللاعب)", inputPlaceholder: "أدخل معرّف اللاعب", image: "", badge: "", packages: [] },
    { id: "roblox", name: "Roblox", currency: "Robux", inputLabel: "اسم الحساب (Username)", inputPlaceholder: "أدخل اسم المستخدم", image: "", badge: "", packages: [] },
    { id: "freefire", name: "Free Fire", currency: "Diamonds", inputLabel: "Player UID", inputPlaceholder: "أدخل UID اللاعب", image: "", badge: "", packages: [] },
    { id: "efootball", name: "eFootball", currency: "Coins", inputLabel: "Konami ID / البريد أو المعرف", inputPlaceholder: "أدخل معرف Konami", image: "", badge: "", packages: [] },
    { id: "codm", name: "Call of Duty Mobile", currency: "CP", inputLabel: "Player ID / UID", inputPlaceholder: "أدخل UID اللاعب", image: "", badge: "", packages: [] },
    { id: "valorant", name: "Valorant", currency: "VP", inputLabel: "Riot ID (#Tag)", inputPlaceholder: "أدخل Riot ID مع Tag", image: "", badge: "", packages: [] }
];

const THEME_COLORS = [
    { id: "purple", name: "بنفسجي جيمرز", accent: "#8b4dff", soft: "rgba(139, 77, 255, .18)" },
    { id: "blue", name: "أزرق نيون", accent: "#278cff", soft: "rgba(39, 140, 255, .18)" },
    { id: "cyan", name: "سماوي", accent: "#28c8e8", soft: "rgba(40, 200, 232, .18)" }
];

let settings = loadSettings();
let catalog = loadCatalog();
let devUnlocked = false;
let csrfToken = "";
let adminAuthenticated = false;
let currentUser = null;
let serverOrders = [];
let customerAuthMode = "register";
let paymentAvailable = false;

async function getCsrfToken() {
    const r = await fetch("/api/csrf", { credentials: "same-origin" });
    if (!r.ok) throw new Error("تعذر بدء جلسة آمنة");
    const data = await r.json();
    csrfToken = data.csrfToken;
    return csrfToken;
}
async function apiRequest(path, options = {}) {
    const headers = { "content-type": "application/json", ...(options.headers || {}) };
    if (options.method && options.method !== "GET") {
        if (!csrfToken) await getCsrfToken();
        headers["x-csrf-token"] = csrfToken;
    }
    const response = await fetch(path, {
        ...options, headers, credentials: "same-origin"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "حدث خطأ في الاتصال بالخادم");
    return data;
}
let selectedGameFilter = "all";
let searchQuery = "";
let activeSelection = null;
let currentOrderRecord = null;

// عناصر DOM
const gameTabsEl = document.getElementById("gameTabs");
const gamesGridEl = document.getElementById("gamesGrid");
const searchInputEl = document.getElementById("searchInput");
const clearSearchBtnEl = document.getElementById("clearSearchBtn");
const navOrdersBtnEl = document.getElementById("navOrdersBtn");
const footerOrdersBtnEl = document.getElementById("footerOrdersBtn");
const footerAdminBtnEl = document.getElementById("footerAdminBtn");

const checkoutModalEl = document.getElementById("checkoutModal");
const closeCheckoutBtnEl = document.getElementById("closeCheckoutBtn");
const checkoutStepFormEl = document.getElementById("checkoutStepForm");
const checkoutStepRefEl = document.getElementById("checkoutStepRef");

const checkoutGameImgEl = document.getElementById("checkoutGameImg");
const checkoutGameNameEl = document.getElementById("checkoutGameName");
const checkoutPkgAmountEl = document.getElementById("checkoutPkgAmount");
const checkoutPkgPriceEl = document.getElementById("checkoutPkgPrice");
const playerInputLabelEl = document.getElementById("playerInputLabel");
const playerIdInputEl = document.getElementById("playerIdInput");
const customerNameInputEl = document.getElementById("customerNameInput");
const customerEmailInputEl = document.getElementById("customerEmailInput");
const customerMobileInputEl = document.getElementById("customerMobileInput");
const customerPasswordInputEl = document.getElementById("customerPasswordInput");
const customerNameGroupEl = document.getElementById("customerNameGroup");
const customerAuthModeBtnEl = document.getElementById("customerAuthModeBtn");
const customerAuthMessageEl = document.getElementById("customerAuthMessage");
const generateRefBtnEl = document.getElementById("generateRefBtn");

const generatedRefCodeEl = document.getElementById("generatedRefCode");
const copyRefBtnEl = document.getElementById("copyRefBtn");
const copyFeedbackEl = document.getElementById("copyFeedback");
const recGameNameEl = document.getElementById("recGameName");
const recPkgAmountEl = document.getElementById("recPkgAmount");
const recPriceEl = document.getElementById("recPrice");
const recPlayerIdEl = document.getElementById("recPlayerId");
const recStatusEl = document.getElementById("recStatus");
const backToFormBtnEl = document.getElementById("backToFormBtn");
const startPaymentBtnEl = document.getElementById("startPaymentBtn");
const paymentResultEl = document.getElementById("paymentResult");

const ordersModalEl = document.getElementById("ordersModal");
const openOrdersBtnEl = document.getElementById("openOrdersBtn");
const closeOrdersBtnEl = document.getElementById("closeOrdersBtn");
const ordersListEl = document.getElementById("ordersList");
const ordersCountBadgeEl = document.getElementById("ordersCountBadge");


const settingsModalEl = document.getElementById("settingsModal");
const openSettingsBtnEl = document.getElementById("openSettingsBtn");
const closeSettingsBtnEl = document.getElementById("closeSettingsBtn");
const darkModeToggleEl = document.getElementById("darkModeToggle");
const colorSwatchesEl = document.getElementById("colorSwatches");
const showImagesToggleEl = document.getElementById("showImagesToggle");
const showBadgesToggleEl = document.getElementById("showBadgesToggle");
const cardDensitySelectEl = document.getElementById("cardDensitySelect");
const currencySelectEl = document.getElementById("currencySelect");
const soundAlertToggleEl = document.getElementById("soundAlertToggle");
const rememberPlayerToggleEl = document.getElementById("rememberPlayerToggle");
const exportDataBtnEl = document.getElementById("exportDataBtn");
const importDataInputEl = document.getElementById("importDataInput");
const resetSettingsBtnEl = document.getElementById("resetSettingsBtn");
const settingsFeedbackEl = document.getElementById("settingsFeedback");

const openDevBtnEl = document.getElementById("openDevBtn");
const devModalEl = document.getElementById("devModal");
const closeDevBtnEl = document.getElementById("closeDevBtn");
const devLockBoxEl = document.getElementById("devLockBox");
const devToolsBoxEl = document.getElementById("devToolsBox");
const devEmailInputEl = document.getElementById("devEmailInput");
const devPasswordInputEl = document.getElementById("devPasswordInput");
const unlockDevBtnEl = document.getElementById("unlockDevBtn");
const devAuthMsgEl = document.getElementById("devAuthMsg");

const newGameNameEl = document.getElementById("newGameName");
const newGameCurrencyEl = document.getElementById("newGameCurrency");
const newGameInputLabelEl = document.getElementById("newGameInputLabel");
const newGameBadgeEl = document.getElementById("newGameBadge");
const newGameImageEl = document.getElementById("newGameImage");
const addGameBtnEl = document.getElementById("addGameBtn");

const devGameSelectEl = document.getElementById("devGameSelect");
const newPkgAmountEl = document.getElementById("newPkgAmount");
const newPkgPriceEl = document.getElementById("newPkgPrice");
const addPkgBtnEl = document.getElementById("addPkgBtn");
const devPackagesManagerEl = document.getElementById("devPackagesManager");
const devFeedbackEl = document.getElementById("devFeedback");

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

function safeImageUrl(value) {
    const url = String(value || "").trim();
    if (!url) return "";
    if (/^https:\/\//i.test(url)) return url;
    if (/^(?!\/\/)[a-z0-9_./-]+\.(?:png|jpe?g|webp|avif|gif)$/i.test(url)) return url;
    return "";
}


function loadCatalog() {
    // بيانات تعريفية للألعاب فقط؛ الأسعار والباقات لا تأتي إلا من قاعدة البيانات.
    return JSON.parse(JSON.stringify(DEFAULT_GAMES));
}

async function saveCatalog() {
    if (!adminAuthenticated) {
        devFeedbackEl.textContent = "سجّل دخول المدير أولاً لحفظ الكتالوج.";
        return false;
    }

    try {
        devFeedbackEl.textContent = "جارٍ حفظ الكتالوج في قاعدة البيانات...";
        const data = await apiRequest("/api/admin/catalog", {
            method: "PUT",
            body: JSON.stringify({ catalog })
        });

        if (!data.saved || !Array.isArray(data.catalog)) {
            throw new Error("لم يؤكد الخادم حفظ الكتالوج.");
        }

        catalog = data.catalog;
        renderTabs();
        renderGamesGrid();
        populateDevGameSelect();
        devFeedbackEl.textContent = "تم حفظ الكتالوج والمنتجات في قاعدة البيانات.";
        return true;
    } catch (error) {
        devFeedbackEl.textContent = `فشل الحفظ: ${error.message}`;
        await loadServerCatalog();
        return false;
    }
}

async function loadServerCatalog() {
    try {
        const data = await apiRequest("/api/catalog");
        catalog = Array.isArray(data.catalog)
            ? data.catalog
            : JSON.parse(JSON.stringify(DEFAULT_GAMES));
        renderTabs();
        renderGamesGrid();
    } catch {
        catalog = JSON.parse(JSON.stringify(DEFAULT_GAMES));
        renderTabs();
        renderGamesGrid();
        console.warn("Server catalog unavailable; no demo prices will be displayed.");
    }
}

function loadSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.SETTINGS));
        return { ...DEFAULT_SETTINGS, ...(saved || {}), currency: "ج.م" };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

function saveSettings() {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
}

function updateOrdersBadge() {
    ordersCountBadgeEl.textContent = String(serverOrders.length);
}

function formatPrice(price) {
    return `${price} ج.م`;
}

function applySettingsToUI() {
    document.documentElement.setAttribute("data-theme", settings.darkMode ? "dark" : "light");
    document.body.classList.toggle("compact-cards", settings.cardDensity === "compact");

    const colorObj = THEME_COLORS.find(c => c.id === settings.accentId) || THEME_COLORS[0];
    document.documentElement.style.setProperty("--accent", colorObj.accent);
    document.documentElement.style.setProperty("--accent-soft", colorObj.soft);

    darkModeToggleEl.checked = settings.darkMode;
    showImagesToggleEl.checked = settings.showImages;
    showBadgesToggleEl.checked = settings.showBadges;
    cardDensitySelectEl.value = settings.cardDensity;
    currencySelectEl.value = settings.currency;
    soundAlertToggleEl.checked = settings.soundAlert;
    rememberPlayerToggleEl.checked = settings.rememberPlayer;

    renderColorSwatches();
    renderGamesGrid();
}

function renderColorSwatches() {
    colorSwatchesEl.innerHTML = "";
    THEME_COLORS.forEach(color => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `swatch-btn ${settings.accentId === color.id ? "active" : ""}`;
        btn.style.backgroundColor = color.accent;
        btn.title = color.name;
        btn.addEventListener("click", () => {
            settings.accentId = color.id;
            saveSettings();
            applySettingsToUI();
        });
        colorSwatchesEl.appendChild(btn);
    });
}

function renderTabs() {
    const tabs = [{ id: "all", name: "الكل" }, ...catalog.map(g => ({ id: g.id, name: g.name }))];
    gameTabsEl.innerHTML = "";
    tabs.forEach(tab => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tab-btn ${selectedGameFilter === tab.id ? "active" : ""}`;
        btn.textContent = tab.name;
        btn.addEventListener("click", () => {
            selectedGameFilter = tab.id;
            renderTabs();
            renderGamesGrid();
        });
        gameTabsEl.appendChild(btn);
    });
}

function renderGamesGrid() {
    const q = searchQuery.trim().toLowerCase();

    const filteredGames = catalog.filter(game => {
        if (selectedGameFilter !== "all" && game.id !== selectedGameFilter) return false;
        if (!q) return true;
        const matchGame = game.name.toLowerCase().includes(q) || game.currency.toLowerCase().includes(q);
        const matchPkg = game.packages.some(p => p.amount.toLowerCase().includes(q));
        return matchGame || matchPkg;
    });

    if (filteredGames.length === 0) {
        const hasCatalog = catalog.length > 0;
        gamesGridEl.innerHTML = `
            <div class="catalog-empty">
                <span class="empty-symbol">${hasCatalog ? "⌕" : "🎮"}</span>
                <h3>${hasCatalog ? "لا توجد نتائج مطابقة" : "قريبًا.. ألعابك المفضلة هنا"}</h3>
                <p>${hasCatalog ? "جرّب اسم لعبة أو باقة مختلفة." : "لم تُنشر باقات وأسعار معتمدة بعد. سيتم عرض المنتجات فور إضافتها من لوحة الإدارة."}</p>
                ${searchQuery ? '<button type="button" class="empty-reset">عرض كل الألعاب</button>' : ""}
            </div>`;
        const reset = gamesGridEl.querySelector(".empty-reset");
        if (reset) reset.addEventListener("click", () => { searchInputEl.value = ""; searchQuery = ""; selectedGameFilter = "all"; renderTabs(); renderGamesGrid(); });
        return;
    }

    gamesGridEl.innerHTML = "";
    filteredGames.forEach(game => {
        const card = document.createElement("article");
        card.className = `game-card game-${String(game.id).replace(/[^a-z0-9-]/gi, "")}`;

        const imageUrl = safeImageUrl(game.image);
        const safeGameName = escapeHtml(game.name);
        const mediaHtml = settings.showImages
            ? `
                <div class="game-media">
                    ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="${safeGameName}" loading="lazy">` : ""}
                    <div class="game-media-fallback" style="display:${imageUrl ? "none" : "grid"};">${safeGameName}</div>
                    ${settings.showBadges && game.badge ? `<span class="game-badge">${escapeHtml(game.badge)}</span>` : ""}
                </div>
            `
            : "";

        const packagesHtml = game.packages.length
            ? game.packages.map(pkg => `
                <button type="button" class="pkg-btn" data-game-id="${escapeHtml(game.id)}" data-pkg-id="${escapeHtml(pkg.id)}">
                    <span class="pkg-amount">${escapeHtml(pkg.amount)}</span>
                    <span class="pkg-price">${escapeHtml(formatPrice(pkg.price))}</span>
                </button>
            `).join("")
            : '<p class="empty-packages">الباقات غير متاحة حاليًا.</p>';

        card.innerHTML = `
            ${mediaHtml}
            <div class="game-body">
                <div class="game-title-row">
                    <h2>${safeGameName}</h2>
                    <span class="game-currency">${escapeHtml(game.currency)}</span>
                </div>
                <div class="packages-list">${packagesHtml}</div>
            </div>
        `;

        card.querySelectorAll(".game-media img").forEach(img => {
            img.addEventListener("error", () => {
                img.style.display = "none";
                const fallback = img.nextElementSibling;
                if (fallback) fallback.style.display = "grid";
            }, { once: true });
        });

        card.querySelectorAll(".pkg-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const pkg = game.packages.find(p => p.id === btn.dataset.pkgId);
                if (pkg) openCheckout(game, pkg);
            });
        });

        gamesGridEl.appendChild(card);
    });
}

function openCheckout(game, pkg) {
    activeSelection = { game, pkg };
    currentOrderRecord = null;

    checkoutStepFormEl.classList.remove("hidden");
    checkoutStepRefEl.classList.add("hidden");
    copyFeedbackEl.textContent = "";

    checkoutGameNameEl.textContent = game.name;
    checkoutPkgAmountEl.textContent = pkg.amount;
    checkoutPkgPriceEl.textContent = formatPrice(pkg.price);
    playerInputLabelEl.textContent = game.inputLabel;
    playerIdInputEl.placeholder = game.inputPlaceholder || "";

    if (settings.showImages && game.image) {
        checkoutGameImgEl.src = game.image;
        checkoutGameImgEl.style.display = "block";
    } else {
        checkoutGameImgEl.style.display = "none";
    }

    if (settings.rememberPlayer) {
        try {
            const savedMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.LAST_PLAYER) || "{}");
            playerIdInputEl.value = savedMap[game.id] || "";
        } catch {
            playerIdInputEl.value = "";
        }
    } else {
        playerIdInputEl.value = "";
    }

    updateCustomerAuthUI();
    checkoutModalEl.classList.add("open");
    playerIdInputEl.focus();
}

function closeCheckout() {
    checkoutModalEl.classList.remove("open");
}

function playBeepAlert() {
    if (!settings.soundAlert) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(740, ctx.currentTime);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.18);
    } catch {}
}

function setCustomerAuthMode(mode) {
    customerAuthMode = mode;
    const registering = mode === "register";
    customerNameGroupEl.classList.toggle("hidden", !registering);
    customerAuthModeBtnEl.textContent = registering
        ? "لدي حساب بالفعل؟ تسجيل الدخول"
        : "ليس لدي حساب؟ إنشاء حساب";
    customerPasswordInputEl.autocomplete = registering ? "new-password" : "current-password";
    customerAuthMessageEl.textContent = registering
        ? "إنشاء الحساب يتطلب كلمة مرور من 12 حرفًا على الأقل."
        : "أدخل بريدك وكلمة المرور لتسجيل الدخول.";
}

function updateCustomerAuthUI() {
    const emailGroup = customerEmailInputEl.closest(".form-group");
    const passwordGroup = customerPasswordInputEl.closest(".form-group");
    if (currentUser) {
        customerNameGroupEl.classList.add("hidden");
        emailGroup?.classList.add("hidden");
        passwordGroup?.classList.add("hidden");
        customerAuthModeBtnEl.classList.add("hidden");
        customerEmailInputEl.value = currentUser.email || "";
        customerAuthMessageEl.textContent = `مسجل الدخول: ${currentUser.name} (${currentUser.email})`;
    } else {
        emailGroup?.classList.remove("hidden");
        passwordGroup?.classList.remove("hidden");
        customerAuthModeBtnEl.classList.remove("hidden");
        setCustomerAuthMode(customerAuthMode);
    }
}

customerAuthModeBtnEl.addEventListener("click", () => {
    setCustomerAuthMode(customerAuthMode === "register" ? "login" : "register");
});

async function ensureCustomerSession() {
    if (currentUser) return currentUser;
    const email = customerEmailInputEl.value.trim();
    const password = customerPasswordInputEl.value;
    if (!email || !password) throw new Error("أدخل البريد الإلكتروني وكلمة المرور أولاً.");
    let data;
    if (customerAuthMode === "register") {
        const name = customerNameInputEl.value.trim();
        if (name.length < 2) throw new Error("اكتب اسمًا صحيحًا.");
        if (password.length < 12) throw new Error("كلمة المرور يجب ألا تقل عن 12 حرفًا.");
        data = await apiRequest("/api/auth/register", {
            method: "POST", body: JSON.stringify({ name, email, password })
        });
    } else {
        data = await apiRequest("/api/auth/login", {
            method: "POST", body: JSON.stringify({ email, password })
        });
    }
    if (!data.user || !data.csrfToken) throw new Error("لم يكتمل تسجيل الدخول.");
    currentUser = data.user;
    csrfToken = data.csrfToken;
    updateCustomerAuthUI();
    await refreshServerOrders();
    return currentUser;
}

async function refreshServerOrders() {
    if (!currentUser) {
        serverOrders = [];
        updateOrdersBadge();
        return;
    }
    const data = await apiRequest("/api/orders");
    serverOrders = Array.isArray(data.orders) ? data.orders : [];
    updateOrdersBadge();
}

generateRefBtnEl.addEventListener("click", async () => {
    if (!activeSelection) return;
    const playerId = playerIdInputEl.value.trim();
    if (!playerId) {
        playerIdInputEl.focus();
        playerIdInputEl.style.borderColor = "var(--danger)";
        return;
    }
    playerIdInputEl.style.borderColor = "";
    const { game, pkg } = activeSelection;
    const productId = Number(pkg.productId);
    if (!Number.isSafeInteger(productId) || productId <= 0) {
        customerAuthMessageEl.textContent = "هذه الباقة غير مرتبطة بمنتج محفوظ. اطلب من الإدارة حفظ الكتالوج ثم أعد المحاولة.";
        return;
    }
    generateRefBtnEl.disabled = true;
    const originalText = generateRefBtnEl.textContent;
    generateRefBtnEl.textContent = "جارٍ تسجيل الطلب...";
    try {
        await ensureCustomerSession();
        const customerMobile = customerMobileInputEl.value.trim();
        if (!/^01[0125][0-9]{8}$/.test(customerMobile)) {
            throw new Error("أدخل رقم موبايل مصري صحيحًا يبدأ بـ 010 أو 011 أو 012 أو 015.");
        }
        const data = await apiRequest("/api/orders", {
            method: "POST",
            body: JSON.stringify({
                items: [{ productId, quantity: 1 }],
                customerMobile, playerId
            })
        });
        const order = data.order;
        if (!order?.id) throw new Error("الخادم لم يُرجع رقم الطلب.");
        if (settings.rememberPlayer) {
            try {
                const savedMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.LAST_PLAYER) || "{}");
                savedMap[game.id] = playerId;
                localStorage.setItem(STORAGE_KEYS.LAST_PLAYER, JSON.stringify(savedMap));
            } catch {}
        }
        currentOrderRecord = order;
        generatedRefCodeEl.textContent = order.id;
        recGameNameEl.textContent = game.name;
        recPkgAmountEl.textContent = pkg.amount;
        recPriceEl.textContent = `${order.total} ${order.currency === "EGP" ? "ج.م" : order.currency}`;
        recPlayerIdEl.textContent = order.playerId;
        recStatusEl.textContent = order.paymentStatus === "paid" ? "تم تأكيد الدفع" : "غير مدفوع — بانتظار الدفع";
        recStatusEl.className = order.paymentStatus === "paid" ? "status-paid" : "status-pending";
        paymentResultEl.textContent = paymentAvailable
            ? "يمكنك الانتقال إلى بوابة الدفع الآمنة لإتمام العملية."
            : "تم تسجيل الطلب فقط. الدفع الحقيقي غير مفعّل حاليًا.";
        startPaymentBtnEl.disabled = !paymentAvailable;
        startPaymentBtnEl.textContent = paymentAvailable ? "متابعة الدفع الآمن" : "الدفع غير متاح حاليًا";
        checkoutStepFormEl.classList.add("hidden");
        checkoutStepRefEl.classList.remove("hidden");
        await refreshServerOrders();
        playBeepAlert();
    } catch (error) {
        customerAuthMessageEl.textContent = error.message || "تعذر تسجيل الطلب.";
    } finally {
        generateRefBtnEl.disabled = false;
        generateRefBtnEl.textContent = originalText;
    }
});

startPaymentBtnEl.addEventListener("click", async () => {
    if (!currentOrderRecord?.id || !paymentAvailable) return;
    startPaymentBtnEl.disabled = true;
    startPaymentBtnEl.textContent = "جارٍ الاتصال ببوابة الدفع...";
    paymentResultEl.textContent = "يتم إنشاء طلب الدفع بأمان...";
    try {
        const data = await apiRequest(`/api/orders/${encodeURIComponent(currentOrderRecord.id)}/pay/fawry`, {
            method: "POST", body: JSON.stringify({})
        });
        const payment = data.payment;
        if (!payment) throw new Error("لم تصل بيانات الدفع من مزود الخدمة.");
        if (payment.paymentUrl && /^https:\/\//i.test(payment.paymentUrl)) {
            window.location.assign(payment.paymentUrl);
            return;
        }
        if (payment.qrCode) {
            paymentResultEl.textContent = "تم إنشاء طلب الدفع. استخدم رمز الدفع الذي وفره مزود الخدمة.";
            const qr = document.createElement("img");
            qr.alt = "رمز الدفع";
            qr.className = "payment-qr";
            if (/^data:image\//i.test(payment.qrCode) || /^https:\/\//i.test(payment.qrCode)) qr.src = payment.qrCode;
            paymentResultEl.appendChild(qr);
        } else {
            paymentResultEl.textContent = "تم إنشاء طلب الدفع. راجع وسيلة الدفع المعروضة في حساب مزود الخدمة.";
        }
    } catch (error) {
        paymentResultEl.textContent = error.message || "تعذر بدء الدفع. حاول لاحقًا.";
        startPaymentBtnEl.disabled = !paymentAvailable;
        startPaymentBtnEl.textContent = "إعادة المحاولة";
    }
});

backToFormBtnEl.addEventListener("click", () => {
    checkoutStepRefEl.classList.add("hidden");
    checkoutStepFormEl.classList.remove("hidden");
});

copyRefBtnEl.addEventListener("click", async () => {
    const code = generatedRefCodeEl.textContent.trim();
    try {
        await navigator.clipboard.writeText(code);
        copyFeedbackEl.textContent = "تم نسخ رقم الطلب.";
    } catch {
        copyFeedbackEl.textContent = `رقم الطلب: ${code}`;
    }
});

closeCheckoutBtnEl.addEventListener("click", closeCheckout);
checkoutModalEl.addEventListener("click", e => {
    if (e.target === checkoutModalEl) closeCheckout();
});

function renderOrdersList() {
    ordersListEl.replaceChildren();
    if (!currentUser) {
        const message = document.createElement("p");
        message.textContent = "سجّل الدخول من نافذة إتمام الطلب لعرض سجل طلباتك.";
        ordersListEl.appendChild(message);
        return;
    }
    if (serverOrders.length === 0) {
        const message = document.createElement("p");
        message.textContent = "لا توجد طلبات مسجلة على حسابك حتى الآن.";
        ordersListEl.appendChild(message);
        return;
    }
    for (const order of serverOrders) {
        const item = document.createElement("div");
        item.className = "order-item";
        const top = document.createElement("div");
        top.className = "order-item-top";
        const id = document.createElement("span");
        id.textContent = `طلب: ${order.id}`;
        const status = document.createElement("span");
        const paid = order.paymentStatus === "paid";
        status.className = paid ? "status-paid" : "status-pending";
        status.textContent = paid ? "مدفوع" : "غير مدفوع";
        top.append(id, status);
        const total = document.createElement("div");
        total.textContent = `الإجمالي: ${order.total} ج.م`;
        const details = document.createElement("div");
        details.style.cssText = "color:var(--muted);font-size:12px;";
        details.textContent = `معرّف اللاعب: ${order.playerId} | ${new Date(order.createdAt).toLocaleString("ar-EG")}`;
        item.append(top, total, details);
        ordersListEl.appendChild(item);
    }
}

openOrdersBtnEl.addEventListener("click", async () => {
    if (currentUser) {
        try { await refreshServerOrders(); }
        catch (error) {
            ordersListEl.textContent = `تعذر تحميل الطلبات: ${error.message}`;
        }
    }
    renderOrdersList();
    ordersModalEl.classList.add("open");
});

if (navOrdersBtnEl) navOrdersBtnEl.addEventListener("click", () => openOrdersBtnEl.click());
if (footerOrdersBtnEl) footerOrdersBtnEl.addEventListener("click", () => openOrdersBtnEl.click());
if (footerAdminBtnEl) footerAdminBtnEl.addEventListener("click", () => openDevBtnEl.click());
const footerYearEl = document.getElementById("footerYear");
if (footerYearEl) footerYearEl.textContent = String(new Date().getFullYear());

closeOrdersBtnEl.addEventListener("click", () => ordersModalEl.classList.remove("open"));
ordersModalEl.addEventListener("click", e => {
    if (e.target === ordersModalEl) ordersModalEl.classList.remove("open");
});

openSettingsBtnEl.addEventListener("click", () => {
    settingsFeedbackEl.textContent = "";
    settingsModalEl.classList.add("open");
});

closeSettingsBtnEl.addEventListener("click", () => settingsModalEl.classList.remove("open"));
settingsModalEl.addEventListener("click", e => {
    if (e.target === settingsModalEl) settingsModalEl.classList.remove("open");
});

darkModeToggleEl.addEventListener("change", () => {
    settings.darkMode = darkModeToggleEl.checked;
    saveSettings();
    applySettingsToUI();
});

showImagesToggleEl.addEventListener("change", () => {
    settings.showImages = showImagesToggleEl.checked;
    saveSettings();
    renderGamesGrid();
});

showBadgesToggleEl.addEventListener("change", () => {
    settings.showBadges = showBadgesToggleEl.checked;
    saveSettings();
    renderGamesGrid();
});

cardDensitySelectEl.addEventListener("change", () => {
    settings.cardDensity = cardDensitySelectEl.value;
    saveSettings();
    applySettingsToUI();
});

currencySelectEl.addEventListener("change", () => {
    settings.currency = "ج.م";
    saveSettings();
    renderGamesGrid();
});

soundAlertToggleEl.addEventListener("change", () => {
    settings.soundAlert = soundAlertToggleEl.checked;
    saveSettings();
});

rememberPlayerToggleEl.addEventListener("change", () => {
    settings.rememberPlayer = rememberPlayerToggleEl.checked;
    saveSettings();
});

exportDataBtnEl.addEventListener("click", () => {
    const payload = { settings, catalog, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "game-topup-backup.json";
    a.click();
    URL.revokeObjectURL(url);
    settingsFeedbackEl.textContent = "تم تصدير النسخة الاحتياطية.";
});

importDataInputEl.addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (data.settings) {
            settings = { ...DEFAULT_SETTINGS, ...data.settings };
            saveSettings();
        }
        if (Array.isArray(data.catalog) && data.catalog.length > 0) {
            if (!adminAuthenticated) throw new Error("يلزم تسجيل دخول المدير لاستيراد الكتالوج.");
            catalog = data.catalog;
            const saved = await saveCatalog();
            if (!saved) throw new Error("فشل حفظ الكتالوج المستورد.");
        }
        applySettingsToUI();
        renderOrdersList();
        settingsFeedbackEl.textContent = "تم استيراد الإعدادات والكتالوج المسموح به. سجل الطلبات لا يُستورد من ملف محلي.";
    } catch (error) {
        settingsFeedbackEl.textContent = error.message || "تعذر قراءة ملف النسخة الاحتياطية.";
    }
    e.target.value = "";
});

resetSettingsBtnEl.addEventListener("click", () => {
    settings = { ...DEFAULT_SETTINGS };
    saveSettings();
    applySettingsToUI();
    settingsFeedbackEl.textContent = "تمت إعادة ضبط الإعدادات للوضع الافتراضي.";
});

function syncDevVisibility() {
    devLockBoxEl.classList.toggle("hidden", devUnlocked);
    devToolsBoxEl.classList.toggle("hidden", !devUnlocked);
    if (devUnlocked) {
        populateDevGameSelect();
        renderDevPackagesManager();
    }
}

function populateDevGameSelect() {
    const prev = devGameSelectEl.value;
    devGameSelectEl.replaceChildren();
    for (const game of catalog) {
        const option = document.createElement("option");
        option.value = game.id;
        option.textContent = `${game.name} (${game.currency})`;
        devGameSelectEl.appendChild(option);
    }
    if (prev && catalog.some(g => g.id === prev)) {
        devGameSelectEl.value = prev;
    }
}

function renderDevPackagesManager() {
    const game = catalog.find(g => g.id === devGameSelectEl.value) || catalog[0];
    if (!game) {
        devPackagesManagerEl.innerHTML = `<p style="color:var(--muted)">لا توجد ألعاب.</p>`;
        return;
    }

    if (!game.packages.length) {
        devPackagesManagerEl.innerHTML = '<p class="admin-empty-packages">لا توجد باقات لهذه اللعبة. أضف أول باقة من النموذج أعلاه.</p>';
        return;
    }

    devPackagesManagerEl.innerHTML = game.packages
        .map(pkg => `
            <div class="dev-pkg-item">
                <span><strong>${escapeHtml(pkg.amount)}</strong></span>
                <div class="dev-pkg-controls">
                    <input type="number" class="dev-price-input" id="price-${escapeHtml(game.id)}-${escapeHtml(pkg.id)}" value="${Number(pkg.price)}" min="1" step="any">
                    <button type="button" class="mini-save-btn" data-game-id="${escapeHtml(game.id)}" data-pkg-id="${escapeHtml(pkg.id)}">حفظ</button>
                    <button type="button" class="mini-del-btn" data-game-id="${escapeHtml(game.id)}" data-pkg-id="${escapeHtml(pkg.id)}">حذف</button>
                </div>
            </div>
        `)
        .join("");
}

window.updatePkgPrice = async function(gameId, pkgId) {
    const input = document.getElementById(`price-${gameId}-${pkgId}`);
    const newPrice = parseFloat(input.value);
    if (isNaN(newPrice) || newPrice <= 0) return;

    const game = catalog.find(g => g.id === gameId);
    const pkg = game && game.packages.find(p => p.id === pkgId);
    if (!pkg) return;

    pkg.price = newPrice;
    const saved = await saveCatalog();
    if (!saved) return;
    renderGamesGrid();
    devFeedbackEl.textContent = `تم تحديث سعر ${pkg.amount} إلى ${formatPrice(newPrice)}.`;
};

window.deletePkg = async function(gameId, pkgId) {
    const game = catalog.find(g => g.id === gameId);
    if (!game) return;
    const previousPackages = game.packages;
    game.packages = game.packages.filter(p => p.id !== pkgId);
    const saved = await saveCatalog();
    if (!saved) { game.packages = previousPackages; return; }
    renderGamesGrid();
    renderDevPackagesManager();
    devFeedbackEl.textContent = "تم حذف الباقة من قاعدة البيانات.";
};

openDevBtnEl.addEventListener("click", () => {
    devAuthMsgEl.textContent = "";
    devFeedbackEl.textContent = "";
    syncDevVisibility();
    devModalEl.classList.add("open");
});

closeDevBtnEl.addEventListener("click", () => devModalEl.classList.remove("open"));
devModalEl.addEventListener("click", e => {
    if (e.target === devModalEl) devModalEl.classList.remove("open");
});

unlockDevBtnEl.addEventListener("click", async () => {
    const email = devEmailInputEl.value.trim();
    const password = devPasswordInputEl.value;
    if (!email || !password) {
        devAuthMsgEl.textContent = "أدخل البريد الإلكتروني وكلمة المرور.";
        return;
    }
    unlockDevBtnEl.disabled = true;
    unlockDevBtnEl.textContent = "جارٍ التحقق...";
    try {
        await getCsrfToken();
        const data = await apiRequest("/api/auth/login", {
            method: "POST", body: JSON.stringify({ email, password })
        });
        if (data.user?.role !== "admin") throw new Error("الحساب ليس مديراً");
        adminAuthenticated = true;
        csrfToken = data.csrfToken || csrfToken;
        devUnlocked = true;
        devAuthMsgEl.textContent = "تم تسجيل دخول المدير بنجاح.";
        syncDevVisibility();
        // تسجيل دخول المدير لا ينشر أي كتالوج تلقائيًا.
    } catch (error) {
        devAuthMsgEl.textContent = error.message;
    } finally {
        unlockDevBtnEl.disabled = false;
        unlockDevBtnEl.textContent = "تسجيل الدخول كمدير";
    }
});

addGameBtnEl.addEventListener("click", async () => {
    const name = newGameNameEl.value.trim();
    const currency = newGameCurrencyEl.value.trim() || "Coins";
    const inputLabel = newGameInputLabelEl.value.trim() || "Player ID";
    const badge = newGameBadgeEl.value.trim();
    const image = newGameImageEl.value.trim();

    if (!name) return;

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const id = `${slug || "game"}-${Date.now().toString().slice(-6)}`;
    catalog.push({
        id,
        name,
        currency,
        inputLabel,
        inputPlaceholder: "أدخل بيانات الحساب",
        image,
        badge,
        packages: []
    });

    const saved = await saveCatalog();
    if (!saved) return;

    devGameSelectEl.value = id;
    renderDevPackagesManager();

    newGameNameEl.value = "";
    newGameCurrencyEl.value = "";
    newGameInputLabelEl.value = "";
    newGameBadgeEl.value = "";
    newGameImageEl.value = "";
    devFeedbackEl.textContent = `تمت إضافة لعبة ${name}. أضف باقاتها الآن.`;
});

addPkgBtnEl.addEventListener("click", async () => {
    const game = catalog.find(g => g.id === devGameSelectEl.value);
    const amount = newPkgAmountEl.value.trim();
    const price = parseFloat(newPkgPriceEl.value);

    if (!game || !amount || isNaN(price) || price <= 0) return;

    game.packages.push({
        id: `${game.id}-${Date.now().toString().slice(-5)}`,
        amount,
        price
    });

    const saved = await saveCatalog();
    if (!saved) return;

    renderDevPackagesManager();
    newPkgAmountEl.value = "";
    newPkgPriceEl.value = "";
    devFeedbackEl.textContent = `تم حفظ باقة ${amount} للعبة ${game.name}.`;
});

devPackagesManagerEl.addEventListener("click", event => {
    const button = event.target.closest("button[data-game-id][data-pkg-id]");
    if (!button) return;
    const { gameId, pkgId } = button.dataset;
    if (button.classList.contains("mini-save-btn")) window.updatePkgPrice(gameId, pkgId);
    if (button.classList.contains("mini-del-btn")) window.deletePkg(gameId, pkgId);
});

checkoutGameImgEl.addEventListener("error", () => { checkoutGameImgEl.style.display = "none"; });

devGameSelectEl.addEventListener("change", renderDevPackagesManager);

searchInputEl.addEventListener("input", () => {
    searchQuery = searchInputEl.value;
    renderGamesGrid();
});

clearSearchBtnEl.addEventListener("click", () => {
    searchInputEl.value = "";
    searchQuery = "";
    renderGamesGrid();
});

// التشغيل الأولي
renderTabs();
applySettingsToUI();
updateOrdersBadge();
setCustomerAuthMode("register");
loadServerCatalog();
(async () => {
    try {
        const response = await fetch("/api/health", { credentials: "same-origin" });
        const health = await response.json();
        paymentAvailable = response.ok && health.paymentProvider === "configured";
        if (paymentAvailable) {
            startPaymentBtnEl.disabled = false;
            startPaymentBtnEl.textContent = "متابعة الدفع الآمن";
        }
    } catch {
        paymentAvailable = false;
    }
})();
(async () => {
    try {
        const data = await apiRequest("/api/auth/me");
        currentUser = data.user || null;
        updateCustomerAuthUI();
        if (currentUser) await refreshServerOrders();
    } catch (error) {
        console.warn("Could not restore customer session:", error.message);
    }
})();