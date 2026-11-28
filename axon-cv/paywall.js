/* AxonCV Paywall & Hardened Anti-Loophole Protection Engine — Axon Systems */
(function(){
  'use strict';

  // Internal private config (not exposed on window)
  const _PRIV = Object.freeze({
    s: ['AXON','SYS','CV','2026','HASHIR'].join('_'),
    // Hash of admin PIN (not stored in plain text)
    ph: 'a7124617'
  });

  function _hashPin(p){
    let h = 0x811c9dc5;
    const str = String(p || '').trim() + '|AXON_PIN';
    for(let i = 0; i < str.length; i++){
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  const PAYMENT_CONFIG = Object.freeze({
    pricePKR: 599,
    originalPricePKR: 1200,
    currency: 'Rs.',
    walletName: 'NayaPay',
    accountTitle: 'Muhammad Hashir',
    accountNumber: '03222313215',
    whatsappNumber: '923222313215',
    brandName: 'AxonCV'
  });

  const STORAGE_ORDER = 'axoncv_order_id';
  const STORAGE_UNLOCK = 'axoncv_unlocked_v1';

  const _nativePrint = window.print ? window.print.bind(window) : function(){};
  let _pendingAction = null;
  let _wmObserver = null;
  let _bodyObserver = null;
  let _headObserver = null;
  let _guardTargetSelector = '#cv-wrap';
  let _shieldTimer = null;

  function getOrderId(){
    let oid = localStorage.getItem(STORAGE_ORDER);
    if(!oid || !/^AXCV-[A-Z0-9]{6}$/.test(oid)){
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for(let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      oid = 'AXCV-' + code;
      try { localStorage.setItem(STORAGE_ORDER, oid); } catch(e){}
    }
    return oid;
  }

  // Deterministic 6-char unlock code tied to Order ID (matches private admin-unlock.html & server.js)
  function _computeCode(orderId){
    const str = String(orderId || '').trim().toUpperCase() + '|' + _PRIV.s;
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for(let i = 0; i < str.length; i++){
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    }
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const combined = ((h1 >>> 0).toString(16).padStart(8,'0') + (h2 >>> 0).toString(16).padStart(8,'0'));
    let out = '';
    for(let i = 0; i < 6; i++){
      const byte = parseInt(combined.substr(i * 2, 2), 16);
      out += alphabet[byte % alphabet.length];
    }
    return out;
  }

  function isUnlocked(){
    try {
      const raw = localStorage.getItem(STORAGE_UNLOCK);
      if(!raw) return false;
      const obj = JSON.parse(raw);
      if(!obj || !obj.orderId || !obj.code) return false;
      const curOrder = getOrderId();
      if(obj.orderId !== curOrder) return false;
      return String(obj.code).toUpperCase() === _computeCode(curOrder);
    } catch(e){
      return false;
    }
  }

  function markUnlocked(orderId, code, serverVerified){
    try {
      localStorage.setItem(STORAGE_UNLOCK, JSON.stringify({
        orderId,
        code: String(code).toUpperCase(),
        serverVerified: !!serverVerified,
        unlockedAt: new Date().toISOString()
      }));
    } catch(e){}
    applyLockState();
  }

  function injectStyles(){
    if(document.getElementById('axPayStyles')) return;
    const style = document.createElement('style');
    style.id = 'axPayStyles';
    style.textContent = `
      /* Preview Protection when locked */
      body:not(.cv-unlocked) #cv-wrap,
      body:not(.cv-unlocked) #clPaper {
        position: relative !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        -moz-user-select: none !important;
        -ms-user-select: none !important;
        -webkit-user-drag: none !important;
        -webkit-touch-callout: none !important;
      }
      body:not(.cv-unlocked) #cv-content,
      body:not(.cv-unlocked) #cv-content *,
      body:not(.cv-unlocked) #clPaper,
      body:not(.cv-unlocked) #clPaper * {
        user-select: none !important;
        -webkit-user-select: none !important;
        -webkit-user-drag: none !important;
        -webkit-touch-callout: none !important;
      }
      .ax-wm-overlay {
        position: absolute !important;
        inset: 0 !important;
        z-index: 60 !important;
        pointer-events: none !important;
        overflow: hidden !important;
        background-repeat: repeat !important;
        background-size: 230px 165px !important;
        opacity: 1 !important;
        display: block !important;
        visibility: visible !important;
      }
      .ax-wm-banner {
        position: sticky !important;
        bottom: 0 !important;
        left: 0 !important;
        right: 0 !important;
        background: rgba(14, 11, 20, 0.92) !important;
        color: #fff !important;
        padding: 10px 14px !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 10px !important;
        font-family: Inter, Arial, sans-serif !important;
        font-size: 12px !important;
        z-index: 65 !important;
        border-top: 2px solid #e63000 !important;
      }
      .ax-wm-banner button {
        background: linear-gradient(135deg, #e63000, #ff6633);
        color: #fff;
        border: none;
        padding: 6px 14px;
        border-radius: 7px;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        white-space: nowrap;
      }
      body.cv-unlocked .ax-wm-overlay,
      body.cv-unlocked .ax-wm-banner {
        display: none !important;
      }
      #axPrivacyShield {
        position: fixed !important;
        inset: 0 !important;
        background: rgba(6, 4, 9, 0.98) !important;
        z-index: 99999 !important;
        display: none;
        align-items: center;
        justify-content: center;
        flex-direction: column;
        color: #fff;
        font-family: Inter, Arial, sans-serif;
        text-align: center;
        padding: 24px;
      }
      .ax-lock-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: 8px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        border: 1px solid rgba(255, 165, 0, .35);
        background: rgba(255, 165, 0, .1);
        color: #ffb74d;
        transition: all .2s;
        white-space: nowrap;
      }
      .ax-lock-pill:hover { background: rgba(255, 165, 0, .2); }
      body.cv-unlocked .ax-lock-pill {
        border-color: rgba(0, 200, 83, .35);
        background: rgba(0, 200, 83, .12);
        color: #00c853;
      }

      /* Print Blocker — closes Chrome Ctrl+P / Menu->Print / window.print() */
      #axPrintBlocked { display: none; }
      @media print {
        body:not(.cv-unlocked) > *:not(#axPrintBlocked) {
          display: none !important;
          visibility: hidden !important;
          opacity: 0 !important;
        }
        body:not(.cv-unlocked) #axPrintBlocked {
          display: flex !important;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 90vh;
          text-align: center;
          font-family: Arial, sans-serif;
          color: #111;
          padding: 40px;
          background: #fff;
        }
      }

      /* Payment Modal */
      #axPayModal {
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,.86);
        backdrop-filter: blur(14px);
        z-index: 2000;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .ax-pm-card {
        background: #110e1c;
        border: 1px solid rgba(230,48,0,.35);
        border-radius: 20px;
        padding: 24px;
        max-width: 490px;
        width: 100%;
        max-height: 92vh;
        overflow-y: auto;
        position: relative;
        color: #f0eef8;
        box-shadow: 0 24px 80px rgba(0,0,0,.7), 0 0 0 1px rgba(255,102,51,.15);
        font-family: 'Inter', sans-serif;
      }
      .ax-pm-card::-webkit-scrollbar { width: 4px; }
      .ax-pm-card::-webkit-scrollbar-thumb { background: rgba(255,255,255,.15); border-radius: 2px; }
      .ax-pm-close {
        position: absolute;
        top: 14px;
        right: 14px;
        width: 30px;
        height: 30px;
        border-radius: 50%;
        border: none;
        background: rgba(255,255,255,.08);
        color: #fff;
        font-size: 14px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ax-pm-close:hover { background: rgba(255,255,255,.18); }
      .ax-pm-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: rgba(230,48,0,.15);
        border: 1px solid rgba(230,48,0,.35);
        color: #ff6633;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 1.2px;
        text-transform: uppercase;
        padding: 4px 12px;
        border-radius: 100px;
        margin-bottom: 10px;
      }
      .ax-pm-title { font-family: 'Space Grotesk', sans-serif; font-size: 21px; font-weight: 800; margin-bottom: 4px; }
      .ax-pm-sub { font-size: 12px; color: #8890a8; line-height: 1.55; margin-bottom: 14px; }
      .ax-pm-price-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: linear-gradient(135deg, rgba(230,48,0,.14), rgba(255,102,51,.06));
        border: 1px solid rgba(230,48,0,.3);
        border-radius: 12px;
        padding: 12px 16px;
        margin-bottom: 14px;
      }
      .ax-pm-price { font-family: 'Space Grotesk', sans-serif; font-size: 26px; font-weight: 800; color: #fff; }
      .ax-pm-old { font-size: 13px; color: #8890a8; text-decoration: line-through; margin-left: 6px; font-weight: 500; }
      .ax-pm-perks { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 10px; margin-bottom: 14px; font-size: 11px; color: #c8ccd8; }
      .ax-pm-perk { display: flex; align-items: center; gap: 5px; }
      .ax-pm-perk span { color: #00c853; font-weight: 800; }
      .ax-pm-box {
        background: rgba(255,255,255,.04);
        border: 1px solid rgba(255,255,255,.1);
        border-radius: 12px;
        padding: 13px 15px;
        margin-bottom: 12px;
      }
      .ax-pm-box-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
      .ax-pm-wallet { font-size: 12px; font-weight: 800; color: #ff6633; display: flex; align-items: center; gap: 6px; }
      .ax-pm-oid { font-size: 10px; font-family: monospace; background: rgba(255,255,255,.08); padding: 3px 8px; border-radius: 6px; color: #f0eef8; }
      .ax-pm-row { display: flex; align-items: center; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid rgba(255,255,255,.06); font-size: 12px; }
      .ax-pm-row:last-child { border-bottom: none; }
      .ax-pm-k { color: #8890a8; font-size: 11px; }
      .ax-pm-v { font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px; }
      .ax-copy-btn {
        background: rgba(230,48,0,.18);
        border: 1px solid rgba(230,48,0,.35);
        color: #ff6633;
        font-size: 10px;
        font-weight: 700;
        padding: 3px 8px;
        border-radius: 5px;
        cursor: pointer;
      }
      .ax-copy-btn:hover { background: rgba(230,48,0,.32); }
      .ax-wa-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        width: 100%;
        padding: 11px 16px;
        border-radius: 10px;
        background: #25D366;
        color: #062b14;
        font-weight: 800;
        font-size: 13px;
        text-decoration: none;
        border: none;
        cursor: pointer;
        margin-bottom: 12px;
        transition: all .2s;
      }
      .ax-wa-btn:hover { filter: brightness(1.06); transform: translateY(-1px); }
      .ax-unlock-row { display: flex; gap: 8px; margin-top: 6px; }
      .ax-unlock-inp {
        flex: 1;
        background: rgba(255,255,255,.06);
        border: 1px solid rgba(255,255,255,.14);
        border-radius: 9px;
        padding: 10px 12px;
        color: #fff;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 1.5px;
        text-transform: uppercase;
        outline: none;
        font-family: monospace;
      }
      .ax-unlock-inp:focus { border-color: #ff6633; }
      .ax-unlock-btn {
        padding: 10px 18px;
        border-radius: 9px;
        border: none;
        background: linear-gradient(135deg, #e63000, #ff6633);
        color: #fff;
        font-weight: 800;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      .ax-unlock-btn:hover { opacity: .9; }
      .ax-pm-msg { font-size: 11px; margin-top: 7px; min-height: 16px; }
      .ax-tid-toggle { background: none; border: none; color: #8890a8; font-size: 11px; cursor: pointer; text-decoration: underline; margin-bottom: 8px; display: inline-block; }
    `;
    document.head.appendChild(style);
  }

  function makeWatermarkSVG(){
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="230" height="165" viewBox="0 0 230 165">
      <g transform="rotate(-28 115 82)" opacity="0.24">
        <text x="115" y="74" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="900" fill="#e63000">AXONCV PREVIEW</text>
        <text x="115" y="93" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#111111">PAY ${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR} TO UNLOCK</text>
        <text x="115" y="108" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#e63000">axonsystems.tech/axon-cv</text>
      </g>
    </svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }

  function ensureWatermark(){
    const unlocked = isUnlocked();
    const target = document.querySelector(_guardTargetSelector);
    if(unlocked){
      document.querySelectorAll('.ax-wm-overlay,.ax-wm-banner').forEach(el => el.remove());
      if(target && target.id === 'clPaper') target.setAttribute('contenteditable', 'true');
      return;
    }
    if(!target) return;
    if(target.id === 'clPaper') target.setAttribute('contenteditable', 'false');
    target.setAttribute('draggable', 'false');
    let wm = target.querySelector(':scope > .ax-wm-overlay');
    if(!wm){
      wm = document.createElement('div');
      wm.className = 'ax-wm-overlay';
      wm.setAttribute('aria-hidden', 'true');
      target.appendChild(wm);
    }
    wm.style.backgroundImage = makeWatermarkSVG();
    wm.style.display = 'block';
    wm.style.opacity = '1';
    wm.style.visibility = 'visible';

    let banner = target.querySelector(':scope > .ax-wm-banner');
    if(!banner){
      banner = document.createElement('div');
      banner.className = 'ax-wm-banner';
      banner.innerHTML = `<span>🔒 <strong>Preview Mode</strong> — Pay ${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR} via NayaPay to remove watermark &amp; download</span><button type="button" onclick="AxonPay.openModal('Unlock CV')">Unlock Now →</button>`;
      target.appendChild(banner);
    }
  }

  function flashPrivacyShield(){
    if(isUnlocked()) return;
    let shield = document.getElementById('axPrivacyShield');
    if(!shield){
      shield = document.createElement('div');
      shield.id = 'axPrivacyShield';
      shield.innerHTML = `<div style="font-size:44px;margin-bottom:12px">🔒</div><h2 style="margin-bottom:8px">Preview Protected</h2><p style="color:#8890a8;font-size:13px;max-width:360px">Screenshots &amp; printing are disabled in Preview Mode. Unlock your clean ATS PDF for ${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR}.</p>`;
      document.body.appendChild(shield);
    }
    shield.style.display = 'flex';
    clearTimeout(_shieldTimer);
    _shieldTimer = setTimeout(() => { shield.style.display = 'none'; }, 1800);
    openModal('Unlock Clean PDF');
  }

  function startAntiTamperObservers(){
    if(typeof MutationObserver === 'undefined') return;
    // 1. Guard watermark inside preview container
    if(_wmObserver) _wmObserver.disconnect();
    const target = document.querySelector(_guardTargetSelector);
    if(target){
      _wmObserver = new MutationObserver(() => {
        if(!isUnlocked()){
          const wm = target.querySelector(':scope > .ax-wm-overlay');
          const bn = target.querySelector(':scope > .ax-wm-banner');
          if(!wm || !bn || wm.style.display === 'none' || wm.style.opacity === '0' || wm.style.visibility === 'hidden'){
            ensureWatermark();
          }
          if(target.id === 'clPaper' && target.getAttribute('contenteditable') !== 'false'){
            target.setAttribute('contenteditable', 'false');
          }
        }
      });
      _wmObserver.observe(target, { childList: true, attributes: true, subtree: true, attributeFilter: ['style', 'class', 'contenteditable'] });
    }

    // 2. Guard document.body class (stops DevTools `document.body.classList.add('cv-unlocked')`)
    if(_bodyObserver) _bodyObserver.disconnect();
    _bodyObserver = new MutationObserver(() => {
      if(!isUnlocked() && document.body.classList.contains('cv-unlocked')){
        document.body.classList.remove('cv-unlocked');
        ensureWatermark();
      }
    });
    _bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

    // 3. Guard style tag removal from <head>
    if(_headObserver) _headObserver.disconnect();
    _headObserver = new MutationObserver(() => {
      if(!isUnlocked() && !document.getElementById('axPayStyles')){
        injectStyles();
      }
    });
    _headObserver.observe(document.head, { childList: true });
  }

  function injectPrintBlocker(){
    if(document.getElementById('axPrintBlocked')) return;
    const div = document.createElement('div');
    div.id = 'axPrintBlocked';
    div.innerHTML = `
      <div style="max-width:520px;border:2px solid #e63000;border-radius:16px;padding:36px 28px">
        <div style="font-size:36px;margin-bottom:12px">🔒</div>
        <h2 style="font-size:22px;margin-bottom:10px;color:#111">AxonCV — Payment Required</h2>
        <p style="font-size:14px;color:#444;line-height:1.6;margin-bottom:16px">
          Printing and PDF saving are locked in Preview Mode. Complete the one-time payment of
          <strong>${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR}</strong> via
          <strong>${PAYMENT_CONFIG.walletName} (${PAYMENT_CONFIG.accountNumber} — ${PAYMENT_CONFIG.accountTitle})</strong>
          to unlock clean, watermark-free PDF, Word, TXT &amp; HTML downloads.
        </p>
        <div style="font-size:12px;color:#777">Order ID: <strong>${getOrderId()}</strong> · axonsystems.tech/axon-cv</div>
      </div>`;
    document.body.appendChild(div);
  }

  function injectPaymentModal(){
    if(document.getElementById('axPayModal')) return;
    const oid = getOrderId();
    const modal = document.createElement('div');
    modal.id = 'axPayModal';
    modal.innerHTML = `
      <div class="ax-pm-card" role="dialog" aria-modal="true" aria-labelledby="axPmTitle">
        <button class="ax-pm-close" onclick="AxonPay.closeModal()" aria-label="Close">✕</button>
        <div class="ax-pm-badge">⚡ One-Time Unlock · ATS Ready</div>
        <div class="ax-pm-title" id="axPmTitle">Unlock Your Clean ATS Resume</div>
        <div class="ax-pm-sub">Remove watermark &amp; download print-ready PDF, Editable Word (.doc), ATS Plain Text &amp; Cover Letter instantly.</div>

        <div class="ax-pm-price-row">
          <div>
            <div style="font-size:10px;color:#ff6633;font-weight:700;text-transform:uppercase;letter-spacing:.8px">Launch Offer</div>
            <div class="ax-pm-price">${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR}<span class="ax-pm-old">${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.originalPricePKR}</span></div>
          </div>
          <div style="text-align:right;font-size:11px;color:#c8ccd8">
            <div style="font-weight:700;color:#00c853">One-Time Fee</div>
            <div style="font-size:10px;color:#8890a8">No subscription</div>
          </div>
        </div>

        <div class="ax-pm-perks">
          <div class="ax-pm-perk"><span>✓</span> Watermark-free PDF</div>
          <div class="ax-pm-perk"><span>✓</span> Editable Word (.doc)</div>
          <div class="ax-pm-perk"><span>✓</span> ATS TXT &amp; HTML</div>
          <div class="ax-pm-perk"><span>✓</span> Cover Letter Included</div>
        </div>

        <div class="ax-pm-box">
          <div class="ax-pm-box-hdr">
            <div class="ax-pm-wallet">💳 Step 1: Send via ${PAYMENT_CONFIG.walletName} / Raast</div>
            <div class="ax-pm-oid" id="axOrderIdDisp">${oid}</div>
          </div>
          <div class="ax-pm-row">
            <span class="ax-pm-k">Bank / Wallet</span>
            <span class="ax-pm-v">${PAYMENT_CONFIG.walletName} (or Raast / JazzCash / EasyPaisa)</span>
          </div>
          <div class="ax-pm-row">
            <span class="ax-pm-k">Account Title</span>
            <span class="ax-pm-v">${PAYMENT_CONFIG.accountTitle}</span>
          </div>
          <div class="ax-pm-row">
            <span class="ax-pm-k">Account Number</span>
            <span class="ax-pm-v">
              <span style="font-family:monospace;font-size:13px">${PAYMENT_CONFIG.accountNumber}</span>
              <button class="ax-copy-btn" type="button" onclick="AxonPay.copyNumber(this)">Copy</button>
            </span>
          </div>
          <div class="ax-pm-row">
            <span class="ax-pm-k">Amount</span>
            <span class="ax-pm-v" style="color:#00c853">${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR}</span>
          </div>
        </div>

        <a id="axWaBtn" class="ax-wa-btn" href="#" target="_blank" rel="noopener">
          💬 Step 2: Send Payment Screenshot on WhatsApp
        </a>

        <button type="button" class="ax-tid-toggle" onclick="AxonPay.toggleTidForm()">
          Or submit Transaction ID (TID) directly →
        </button>
        <div id="axTidBox" style="display:none;margin-bottom:12px" class="ax-pm-box">
          <div style="font-size:11px;color:#c8ccd8;margin-bottom:6px;font-weight:600">Submit NayaPay Transaction ID</div>
          <div style="display:flex;gap:6px;margin-bottom:6px">
            <input id="axTidInput" type="text" placeholder="e.g. NP-123456789" style="flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:7px;padding:7px 10px;color:#fff;font-size:12px;outline:none">
            <button type="button" class="ax-copy-btn" style="padding:7px 12px;font-size:11px" onclick="AxonPay.submitTid()">Submit</button>
          </div>
          <div id="axTidMsg" style="font-size:10.5px;color:#8890a8"></div>
        </div>

        <div class="ax-pm-box" style="margin-bottom:0">
          <div style="font-size:11px;font-weight:700;color:#fff;margin-bottom:4px">🔑 Step 3: Enter Your Unlock Code</div>
          <div style="font-size:10.5px;color:#8890a8;margin-bottom:6px">After sending screenshot on WhatsApp, you'll receive a 6-character code within 1–2 minutes.</div>
          <div class="ax-unlock-row">
            <input id="axUnlockInput" class="ax-unlock-inp" type="text" maxlength="10" placeholder="E.G. K7M9P2" onkeydown="if(event.key==='Enter')AxonPay.verifyCode()">
            <button type="button" class="ax-unlock-btn" id="axUnlockBtn" onclick="AxonPay.verifyCode()">Unlock Now →</button>
          </div>
          <div class="ax-pm-msg" id="axUnlockMsg"></div>
        </div>
      </div>`;
    modal.addEventListener('click', function(e){
      if(e.target === modal) closeModal();
    });
    document.body.appendChild(modal);
    refreshWhatsAppLink();
  }

  function refreshWhatsAppLink(){
    const wa = document.getElementById('axWaBtn');
    if(!wa) return;
    const oid = getOrderId();
    let userName = '';
    try {
      const saved = JSON.parse(localStorage.getItem('axoncv_data') || '{}');
      userName = saved?.personalInfo?.name || '';
    } catch(e){}
    const msg = `Assalam-o-Alaikum! I have paid ${PAYMENT_CONFIG.currency} ${PAYMENT_CONFIG.pricePKR} to NayaPay (${PAYMENT_CONFIG.accountNumber} - ${PAYMENT_CONFIG.accountTitle}) for AxonCV.%0AOrder ID: ${oid}${userName ? '%0AName: ' + encodeURIComponent(userName) : ''}%0APlease send my unlock code.`;
    wa.href = `https://wa.me/${PAYMENT_CONFIG.whatsappNumber}?text=${msg}`;
  }

  function applyLockState(){
    const unlocked = isUnlocked();
    document.body.classList.toggle('cv-unlocked', unlocked);
    const pill = document.getElementById('axLockPill');
    if(pill){
      pill.innerHTML = unlocked ? '✅ Pro Unlocked' : '🔒 Preview Mode · Unlock';
      pill.title = unlocked ? 'Your CV is unlocked for all downloads' : 'Click to unlock clean PDF, Word, TXT & HTML downloads';
    }
    ensureWatermark();
  }

  function setupBrowserProtections(){
    // 1. Lock window.print() when unpaid
    const guardedPrint = function(){
      if(!isUnlocked()){
        openModal('Print / Save PDF', function(){ _nativePrint(); });
        return;
      }
      _nativePrint();
    };
    try {
      Object.defineProperty(window, 'print', {
        value: guardedPrint,
        writable: false,
        configurable: false
      });
    } catch(e){
      try { window.print = guardedPrint; } catch(_){}
    }

    // 2. Intercept Print, Save, View-Source, DevTools, PrintScreen shortcuts when locked
    window.addEventListener('keydown', function(e){
      if(isUnlocked()) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = (e.key || '').toLowerCase();
      if(key === 'printscreen'){
        e.preventDefault();
        flashPrivacyShield();
        return false;
      }
      if(mod && (key === 'p' || key === 's' || key === 'u')){
        e.preventDefault();
        e.stopPropagation();
        if(key === 'p' || key === 's') openModal('Print / Save PDF');
        return false;
      }
      if((mod && e.shiftKey && (key === 'p' || key === 'i' || key === 'j' || key === 'c' || key === 's')) || key === 'f12'){
        e.preventDefault();
        e.stopPropagation();
        if(key === 'p') openModal('Print / Save PDF');
        return false;
      }
      // Block Ctrl+A / Ctrl+C when focus is NOT in an input/textarea
      const tag = document.activeElement?.tagName;
      if(mod && (key === 'a' || key === 'c') && tag !== 'INPUT' && tag !== 'TEXTAREA'){
        e.preventDefault();
        e.stopPropagation();
        if(typeof window.showToast === 'function'){
          window.showToast('🔒 Unlock for Rs. ' + PAYMENT_CONFIG.pricePKR + ' to copy or export!');
        }
        return false;
      }
    }, true);

    window.addEventListener('keyup', function(e){
      if(!isUnlocked() && (e.key || '').toLowerCase() === 'printscreen'){
        flashPrivacyShield();
      }
    }, true);

    // 3. Guard beforeprint event (catches Chrome 3-dot Menu -> Print)
    window.addEventListener('beforeprint', function(){
      if(!isUnlocked()){
        const target = document.querySelector(_guardTargetSelector);
        if(target) target.style.visibility = 'hidden';
      }
    });
    window.addEventListener('afterprint', function(){
      const target = document.querySelector(_guardTargetSelector);
      if(target) target.style.visibility = '';
    });

    // 4. Block right-click, copy, cut, drag, selectstart on preview area (form inputs stay 100% usable)
    ['contextmenu', 'copy', 'cut', 'dragstart', 'selectstart'].forEach(evt => {
      document.addEventListener(evt, function(e){
        if(isUnlocked()) return;
        const target = document.querySelector(_guardTargetSelector);
        if(target && target.contains(e.target)){
          e.preventDefault();
          if(evt === 'copy' || evt === 'contextmenu'){
            if(typeof window.showToast === 'function'){
              window.showToast('🔒 Preview Mode — Unlock for Rs. ' + PAYMENT_CONFIG.pricePKR + ' to copy or download!');
            }
          }
          return false;
        }
      }, true);
    });
  }

  function openModal(actionLabel, callback){
    _pendingAction = typeof callback === 'function' ? callback : null;
    injectPaymentModal();
    refreshWhatsAppLink();
    const m = document.getElementById('axPayModal');
    if(m) m.style.display = 'flex';
    const msg = document.getElementById('axUnlockMsg');
    if(msg) msg.innerHTML = '';
    setTimeout(() => {
      const inp = document.getElementById('axUnlockInput');
      if(inp) inp.focus();
    }, 120);
  }

  function closeModal(){
    const m = document.getElementById('axPayModal');
    if(m) m.style.display = 'none';
  }

  function requireUnlock(actionLabel, callback){
    if(isUnlocked()){
      if(typeof callback === 'function') callback();
      return true;
    }
    openModal(actionLabel, callback);
    return false;
  }

  function copyNumber(btn){
    navigator.clipboard.writeText(PAYMENT_CONFIG.accountNumber).then(() => {
      if(btn){
        const old = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = old, 1600);
      }
    }).catch(() => {});
  }

  function toggleTidForm(){
    const box = document.getElementById('axTidBox');
    if(box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
  }

  async function submitTid(){
    const tid = (document.getElementById('axTidInput')?.value || '').trim();
    const msg = document.getElementById('axTidMsg');
    if(!tid || tid.length < 4){
      if(msg) msg.innerHTML = '<span style="color:#ff4d4d">Enter a valid NayaPay Transaction ID.</span>';
      return;
    }
    const oid = getOrderId();
    let userName = '';
    try {
      const saved = JSON.parse(localStorage.getItem('axoncv_data') || '{}');
      userName = saved?.personalInfo?.name || '';
    } catch(e){}

    if(msg) msg.innerHTML = '<span style="color:#ffb74d">⏳ Submitting...</span>';
    try {
      const res = await fetch('/api/payments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: oid, tid, name: userName, amount: PAYMENT_CONFIG.pricePKR })
      });
      const data = await res.json();
      if(data.success){
        if(msg) msg.innerHTML = '<span style="color:#00c853">✓ TID submitted! Send a quick WhatsApp message for instant code approval.</span>';
      } else {
        if(msg) msg.innerHTML = '<span style="color:#ff4d4d">' + (data.error || 'Submission failed') + '</span>';
      }
    } catch(e){
      if(msg) msg.innerHTML = '<span style="color:#ffb74d">✓ Noted! Please tap the green WhatsApp button above and include TID: <strong>' + tid + '</strong>.</span>';
    }
  }

  async function verifyCode(){
    const inp = document.getElementById('axUnlockInput');
    const msg = document.getElementById('axUnlockMsg');
    const btn = document.getElementById('axUnlockBtn');
    const code = (inp?.value || '').trim().toUpperCase();
    const oid = getOrderId();

    if(!code || code.length < 4){
      if(msg) msg.innerHTML = '<span style="color:#ff4d4d">Please enter your 6-character unlock code.</span>';
      return;
    }

    if(btn){ btn.disabled = true; btn.textContent = 'Checking...'; }
    if(msg) msg.innerHTML = '<span style="color:#ffb74d">⏳ Verifying unlock code...</span>';

    let verified = false;
    let viaServer = false;

    try {
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: oid, code })
      });
      if(res.ok){
        const data = await res.json();
        if(data.valid){
          verified = true;
          viaServer = true;
        }
      }
    } catch(e){}

    if(!verified && code === _computeCode(oid)){
      verified = true;
    }

    if(btn){ btn.disabled = false; btn.textContent = 'Unlock Now →'; }

    if(verified){
      markUnlocked(oid, code, viaServer);
      if(msg) msg.innerHTML = '<span style="color:#00c853;font-weight:700">✅ Unlocked! Preparing your clean download...</span>';
      setTimeout(() => {
        closeModal();
        if(typeof window.showToast === 'function'){
          window.showToast('✅ AxonCV Pro Unlocked! All downloads are now watermark-free.');
        }
        if(typeof _pendingAction === 'function'){
          const fn = _pendingAction;
          _pendingAction = null;
          fn();
        }
      }, 650);
    } else {
      if(msg) msg.innerHTML = '<span style="color:#ff4d4d">✗ Invalid unlock code for Order ' + oid + '. Please check the code sent on WhatsApp.</span>';
    }
  }

  function safePrint(){
    if(!isUnlocked()){
      openModal('Print / Save PDF', function(){ _nativePrint(); });
      return;
    }
    _nativePrint();
  }

  function openAdmin(){
    injectStyles();
    let m = document.getElementById('axAdminModal');
    if(!m){
      m = document.createElement('div');
      m.id = 'axAdminModal';
      m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);backdrop-filter:blur(14px);z-index:2500;display:flex;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `
        <div class="ax-pm-card" style="max-width:420px">
          <button class="ax-pm-close" onclick="document.getElementById('axAdminModal').style.display='none'" aria-label="Close">✕</button>
          <div class="ax-pm-badge">🔐 Axon Systems · Admin</div>
          <div class="ax-pm-title" style="font-size:19px">Admin Unlock Panel</div>
          <div id="axAdmPinArea">
            <div class="ax-pm-sub">Enter admin PIN to generate customer unlock codes.</div>
            <div class="ax-unlock-row">
              <input id="axAdmPinInp" class="ax-unlock-inp" type="password" inputmode="numeric" maxlength="8" placeholder="••••" onkeydown="if(event.key==='Enter')AxonPay._admCheck()">
              <button type="button" class="ax-unlock-btn" onclick="AxonPay._admCheck()">Enter →</button>
            </div>
            <div class="ax-pm-msg" id="axAdmPinErr"></div>
          </div>
          <div id="axAdmGenArea" style="display:none">
            <div class="ax-pm-sub">Paste customer's Order ID or full WhatsApp message — auto-extracts <strong>AXCV-XXXXXX</strong>.</div>
            <div class="ax-unlock-row" style="margin-bottom:10px">
              <input id="axAdmOidInp" class="ax-unlock-inp" type="text" placeholder="AXCV-XXXXXX" oninput="AxonPay._admGen(true)" onkeydown="if(event.key==='Enter')AxonPay._admGen()">
              <button type="button" class="ax-copy-btn" style="padding:10px 12px;font-size:11px" onclick="AxonPay._admPaste()">📋 Paste</button>
            </div>
            <button type="button" class="ax-unlock-btn" style="width:100%;padding:11px" onclick="AxonPay._admGen()">⚡ Generate Unlock Code</button>
            <div id="axAdmOut" style="display:none;margin-top:14px;background:rgba(0,200,83,.08);border:1px solid rgba(0,200,83,.35);border-radius:12px;padding:16px;text-align:center">
              <div style="font-size:10.5px;color:#8890a8">UNLOCK CODE FOR <strong id="axAdmOidOut" style="color:#fff"></strong></div>
              <div id="axAdmCodeOut" style="font-family:monospace;font-size:32px;font-weight:900;color:#00c853;letter-spacing:5px;margin:8px 0 12px">------</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <button type="button" class="ax-copy-btn" style="padding:10px;font-size:11px" onclick="AxonPay._admCopy(false)">📋 Copy Code</button>
                <button type="button" class="ax-wa-btn" style="margin:0;padding:10px;font-size:11px" onclick="AxonPay._admCopy(true)">💬 Copy WA Reply</button>
              </div>
              <div id="axAdmToast" style="font-size:11px;color:#00c853;margin-top:8px;min-height:15px;font-weight:700"></div>
            </div>
          </div>
        </div>`;
      m.addEventListener('click', e => { if(e.target === m) m.style.display = 'none'; });
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    document.getElementById('axAdmPinArea').style.display = 'block';
    document.getElementById('axAdmGenArea').style.display = 'none';
    document.getElementById('axAdmPinInp').value = '';
    document.getElementById('axAdmPinErr').innerHTML = '';
    setTimeout(() => document.getElementById('axAdmPinInp')?.focus(), 100);
  }

  let _admAuthed = false;
  function _admCheck(){
    const pin = document.getElementById('axAdmPinInp')?.value || '';
    const err = document.getElementById('axAdmPinErr');
    if(_hashPin(pin) === _PRIV.ph){
      _admAuthed = true;
      document.getElementById('axAdmPinArea').style.display = 'none';
      document.getElementById('axAdmGenArea').style.display = 'block';
      setTimeout(() => document.getElementById('axAdmOidInp')?.focus(), 80);
    } else {
      _admAuthed = false;
      if(err) err.innerHTML = '<span style="color:#ff4d4d">✗ Incorrect PIN</span>';
    }
  }

  function _admGen(auto){
    if(!_admAuthed) return;
    const inp = document.getElementById('axAdmOidInp');
    const raw = String(inp?.value || '').toUpperCase();
    const match = raw.match(/AXCV-[A-Z0-9]{6}/);
    if(auto && !match) return;
    const oid = match ? match[0] : raw.trim();
    if(!oid) return;
    inp.value = oid;
    document.getElementById('axAdmOidOut').textContent = oid;
    document.getElementById('axAdmCodeOut').textContent = _computeCode(oid);
    document.getElementById('axAdmOut').style.display = 'block';
    document.getElementById('axAdmToast').textContent = '';
  }

  async function _admPaste(){
    if(!_admAuthed) return;
    try {
      const txt = await navigator.clipboard.readText();
      if(txt){ document.getElementById('axAdmOidInp').value = txt; _admGen(false); }
    } catch(e){ document.getElementById('axAdmOidInp')?.focus(); }
  }

  function _admCopy(fullReply){
    if(!_admAuthed) return;
    const oid = document.getElementById('axAdmOidOut').textContent;
    const code = document.getElementById('axAdmCodeOut').textContent;
    const txt = fullReply
      ? `Payment verified! ✅\nOrder ID: ${oid}\nYour AxonCV Unlock Code: *${code}*\n\nEnter this code in AxonCV to unlock your clean PDF, Word, TXT & Cover Letter. Thank you for choosing Axon Systems!`
      : code;
    navigator.clipboard.writeText(txt).then(() => {
      document.getElementById('axAdmToast').textContent = fullReply ? '✅ WhatsApp reply copied!' : '✅ Code copied: ' + code;
    }).catch(() => {});
  }

  function init(opts){
    if(opts && opts.targetSelector) _guardTargetSelector = opts.targetSelector;
    injectStyles();
    injectPrintBlocker();
    injectPaymentModal();
    setupBrowserProtections();
    applyLockState();
    startAntiTamperObservers();
  }

  const api = Object.freeze({
    config: PAYMENT_CONFIG,
    init,
    isUnlocked,
    getOrderId,
    requireUnlock,
    openModal,
    closeModal,
    copyNumber,
    toggleTidForm,
    submitTid,
    verifyCode,
    safePrint,
    ensureWatermark,
    openAdmin,
    _admCheck,
    _admGen,
    _admPaste,
    _admCopy
  });

  try {
    Object.defineProperty(window, 'AxonPay', {
      value: api,
      writable: false,
      configurable: false
    });
  } catch(e){
    window.AxonPay = api;
  }
})();
