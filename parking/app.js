(function () {
  'use strict';

  var CONFIG = {
    capacity: 18,
    freeMinutes: 30,
    unitMinutes: 30,
    pricePerUnit: 4,
    capAmount: 80,
    cycleMinutes: 1440
  };
  var STORAGE_KEY = 'lwp_parking_commercial_v1';
  var PROVINCES = '京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼';
  var REGION_LETTERS = {
    '京': 'ABCDEFGHJKLMNPQY',
    '津': 'ABCDEFGHJKLMNPQR',
    '沪': 'ABCDEFGHJKLMNPQR',
    '渝': 'ABCDEFGH',
    '冀': 'ABCDEFGHJKLMX',
    '豫': 'ABCDEFGHJKLMNPQRSUV',
    '云': 'ABCDEFGHJKLMNPQRS',
    '辽': 'ABCDEFGHJKLMNP',
    '黑': 'ABCDEFGHJKLMN',
    '湘': 'ABCDEFGHJKLMNU',
    '皖': 'ABCDEFGHJKLMNPQRS',
    '鲁': 'ABCDEFGHJKLMNPQRSUVY',
    '新': 'ABCDEFGHJKLMNP',
    '苏': 'ABCDEFGHJKLMNU',
    '浙': 'ABCDEFGHJKL',
    '赣': 'ABCDEFGHJKLM',
    '鄂': 'ABCDEFGHJKLMNPQRS',
    '桂': 'ABCDEFGHJKLMNPQR',
    '甘': 'ABCDEFGHJKLMNP',
    '晋': 'ABCDEFGHJKLM',
    '蒙': 'ABCDEFGHJKLM',
    '陕': 'ABCDEFGHJKUV',
    '吉': 'ABCDEFGHJK',
    '闽': 'ABCDEFGHJK',
    '贵': 'ABCDEFGHJ',
    '粤': 'ABCDEFGHJKLMNPQRSTUVWXY',
    '青': 'ABCDEFGH',
    '藏': 'ABCDEFGH',
    '川': 'ABCDEFGHJKLMNPQRSTUVW',
    '宁': 'ABCDE',
    '琼': 'ABCDE'
  };

  var state = null;
  var currentQuote = null;
  var memberFreeUsed = false;
  var newEnergyMode = false;

  function nowMs() {
    return Date.now();
  }

  function todayKey(timestamp) {
    var date = new Date(timestamp || nowMs());
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + month + '-' + day;
  }

  function formatDateTime(timestamp) {
    var date = new Date(timestamp);
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');
    var hour = String(date.getHours()).padStart(2, '0');
    var minute = String(date.getMinutes()).padStart(2, '0');
    return date.getFullYear() + '-' + month + '-' + day + ' ' + hour + ':' + minute;
  }

  function formatDuration(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    var hours = Math.floor(total / 60);
    var mins = total % 60;
    if (hours <= 0) return mins + ' 分钟';
    return hours + ' 小时' + (mins > 0 ? ' ' + mins + ' 分钟' : '');
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function createDefaultState() {
    var now = nowMs();
    return {
      version: 1,
      member: {
        id: 'M001',
        name: 'lw',
        level: 'V3',
        pearls: 1280,
        boundPlates: ['苏E8K521', '苏A12345']
      },
      benefitUsage: {},
      autopay: false,
      activeSessions: [
        {
          id: 'S' + now + '1',
          plate: '苏E8K521',
          enterAt: now - 105 * 60 * 1000,
          gate: '东入口'
        },
        {
          id: 'S' + now + '2',
          plate: '苏A12345',
          enterAt: now - 760 * 60 * 1000,
          gate: '东入口'
        },
        {
          id: 'S' + now + '3',
          plate: '苏E7T330',
          enterAt: now - 18 * 60 * 1000,
          gate: '地下车库入口'
        }
      ],
      paidRecords: [
        {
          id: 'P' + (now - 86400000),
          plate: '苏E6D207',
          enterAt: now - 28 * 60 * 60 * 1000,
          leftAt: now - 25 * 60 * 60 * 1000,
          minutes: 180,
          baseFee: 20,
          feeAfterFree: 20,
          discount: 0,
          finalFee: 20,
          freeMinutes: 0,
          memberLevel: '',
          invoiceRequested: false
        },
        {
          id: 'P' + (now - 172800000),
          plate: '苏A12345',
          enterAt: now - 51 * 60 * 60 * 1000,
          leftAt: now - 48 * 60 * 60 * 1000,
          minutes: 180,
          baseFee: 20,
          feeAfterFree: 4,
          discount: 0,
          finalFee: 4,
          freeMinutes: 120,
          memberLevel: 'V3',
          invoiceRequested: true
        }
      ]
    };
  }

  function loadState() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && saved.version === 1 && Array.isArray(saved.activeSessions) &&
          Array.isArray(saved.paidRecords) && saved.member) {
        state = saved;
        return;
      }
    } catch (e) {}
    state = createDefaultState();
    saveState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function showToast(message) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () {
      toast.hidden = true;
    }, 2200);
  }

  function normalizePlate(raw) {
    return String(raw || '').replace(/^\s+|\s+$/g, '').toUpperCase();
  }

  function validatePlate(raw) {
    var plate = normalizePlate(raw);
    if (!plate) return { ok: false, message: '请输入车牌号' };
    if (/\s/.test(plate)) return { ok: false, message: '车牌号中不能包含空格' };
    if (PROVINCES.indexOf(plate.charAt(0)) === -1) {
      return { ok: false, message: '请选择正确的省份简称' };
    }
    var regionPattern = /^[A-HJ-NP-Z]$/;
    var serialPattern = /^[A-HJ-NP-Z0-9]+$/;
    if (!regionPattern.test(plate.charAt(1))) {
      return { ok: false, message: '请输入正确的发牌机关字母' };
    }
    var allowedRegions = REGION_LETTERS[plate.charAt(0)] || '';
    if (allowedRegions.indexOf(plate.charAt(1)) === -1) {
      return { ok: false, message: '该省份没有这名发牌机关代号' };
    }
    if (plate.length === 7 && serialPattern.test(plate.slice(2))) {
      return { ok: true, plate: plate, kind: 'ordinary' };
    }
    if (plate.length === 8 && (plate.charAt(2) === 'D' || plate.charAt(2) === 'F') &&
        serialPattern.test(plate.slice(3))) {
      return { ok: true, plate: plate, kind: 'new-energy' };
    }
    return { ok: false, message: '车牌格式不正确，请核对后重试' };
  }

  function cycleFee(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    if (total <= CONFIG.freeMinutes) {
      return { billableMinutes: 0, units: 0, rawAmount: 0, amount: 0 };
    }
    var billable = total - CONFIG.freeMinutes;
    var units = Math.ceil(billable / CONFIG.unitMinutes);
    var raw = units * CONFIG.pricePerUnit;
    return {
      billableMinutes: billable,
      units: units,
      rawAmount: raw,
      amount: Math.min(raw, CONFIG.capAmount)
    };
  }

  function calculateBaseFee(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    var fullCycles = Math.floor(total / CONFIG.cycleMinutes);
    var remainderMinutes = total % CONFIG.cycleMinutes;
    var remainder = cycleFee(remainderMinutes);
    return {
      minutes: total,
      fullCycles: fullCycles,
      remainderMinutes: remainderMinutes,
      billableMinutes: remainder.billableMinutes,
      units: remainder.units,
      rawAmount: remainder.rawAmount,
      amount: fullCycles * CONFIG.capAmount + remainder.amount
    };
  }

  function memberLevelFreeMinutes(level) {
    if (level === 'V3') return 120;
    if (level === 'V4') return 180;
    if (level === 'V5') return 360;
    return 0;
  }

  function memberForPlate(plate) {
    if (state.member.boundPlates.indexOf(plate) >= 0) {
      return state.member;
    }
    return null;
  }

  function benefitKey(member, plate, timestamp) {
    return member.id + '|' + plate + '|' + todayKey(timestamp);
  }

  function openModal(html) {
    document.getElementById('modalContent').innerHTML = html;
    document.getElementById('modalMask').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    document.getElementById('modalMask').hidden = true;
    document.getElementById('modalContent').innerHTML = '';
    document.body.style.overflow = '';
  }

  function renderMemberSummary() {
    var pearl = document.getElementById('memberPearlCount');
    if (pearl) pearl.textContent = state.member.pearls + ' 珑珠';
  }

  function switchTab(tab) {
    var tabs = ['home', 'brand', 'parking', 'member'];
    var titles = {
      home: '智慧停车',
      brand: '品牌服务',
      parking: '停车缴费',
      member: '会员中心'
    };
    tabs.forEach(function (name) {
      var view = document.getElementById('view-' + name);
      if (view) view.hidden = name !== tab;
    });
    document.querySelectorAll('.bottom-nav button').forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-tab') === tab);
    });
    document.getElementById('pageTitle').textContent = titles[tab];
    renderMemberSummary();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setActiveTab(tab) {
    switchTab(tab);
  }

  function renderPlateGrid() {
    var input = document.getElementById('plateHiddenInput');
    var raw = normalizePlate(input.value);
    var maxLength = newEnergyMode ? 8 : 7;
    if (raw.length > maxLength) {
      raw = raw.slice(0, maxLength);
      input.value = raw;
    }
    var chars = Array.from(raw);
    var count = newEnergyMode ? 8 : 7;
    var html = '';
    for (var i = 0; i < count; i++) {
      html += '<button class="plate-cell ' + (i === chars.length ? 'active ' : '') +
        (chars[i] ? 'filled' : '') + '" type="button">' +
        (chars[i] ? escapeHtml(chars[i]) : '') + '</button>';
    }
    if (!newEnergyMode) {
      html += '<button class="energy-cell" id="energyModeBtn" type="button">' +
        '<strong>＋</strong><span>新能源</span></button>';
    }
    var grid = document.getElementById('plateGrid');
    grid.classList.toggle('energy-mode', newEnergyMode);
    grid.innerHTML = html;
    document.getElementById('plateModeSwitch').hidden = !newEnergyMode;
  }

  function setPlateValue(value) {
    var input = document.getElementById('plateHiddenInput');
    input.value = normalizePlate(value);
    renderPlateGrid();
  }

  function renderQuoteModal(quote, selectedPearl) {
    var pearlOptionHtml = '';
    if (quote.pearlAvailableYuan > 0) {
      pearlOptionHtml =
        '<label class="pearl-option">' +
        '<input type="checkbox" id="usePearlCheckbox"' +
        (selectedPearl ? ' checked' : '') + '>' +
        '<span>使用珑珠抵扣 ¥' + quote.pearlAvailableYuan.toFixed(2) +
        '（' + quote.pearlAvailableYuan * 10 + ' 珑珠）</span>' +
        '</label>';
    }
    var discount = selectedPearl ? quote.pearlAvailableYuan : 0;
    var finalFee = Math.max(0, quote.feeAfterFree - discount);
    var html = '<h2 class="modal-title">停车费用</h2>' +
      '<p class="modal-subtitle">' + quote.gate + ' · ' + formatDateTime(quote.enterAt) +
      ' 入场</p>' +
      '<div class="status-hero">' +
      '<div class="plate-number">' + escapeHtml(quote.plate) + '</div>' +
      '<div class="amount"><small>¥</small>' + finalFee.toFixed(2) + '</div>' +
      '<div class="fee-lines">' +
      feeLine('停车时长', formatDuration(quote.minutes)) +
      feeLine('标准费用', '¥' + quote.baseFee.toFixed(2)) +
      (quote.freeMinutes > 0
        ? feeLine('会员 ' + quote.level + ' 免费 ' + quote.freeMinutes + ' 分钟',
          '-¥' + (quote.baseFee - quote.feeAfterFree).toFixed(2), true)
        : '') +
      (quote.freeMinutes > 0
        ? feeLine('优惠后停车费', '¥' + quote.feeAfterFree.toFixed(2))
        : '') +
      '</div></div>' +
      pearlOptionHtml +
      '<button class="modal-action" id="confirmPayBtn">' +
      (finalFee === 0 ? '确认出场' : '确认支付 ¥' + finalFee.toFixed(2)) +
      '</button>' +
      '<button class="modal-secondary" id="cancelPayBtn">稍后支付</button>';
    openModal(html);
    var checkbox = document.getElementById('usePearlCheckbox');
    if (checkbox) {
      checkbox.addEventListener('change', function () {
        renderQuoteModal(quote, checkbox.checked);
      });
    }
    document.getElementById('cancelPayBtn').addEventListener('click', closeModal);
    document.getElementById('confirmPayBtn').addEventListener('click', function () {
      confirmPayment(quote, selectedPearl);
    });
  }

  function feeLine(label, value, discount) {
    return '<div class="fee-line ' + (discount ? 'discount' : '') + '">' +
      '<span>' + label + '</span><strong>' + value + '</strong></div>';
  }

  function queryFee() {
    var checked = validatePlate(document.getElementById('plateHiddenInput').value);
    if (!checked.ok) {
      showToast(checked.message);
      return;
    }
    var plate = checked.plate;
    var session = state.activeSessions.find(function (item) {
      return item.plate === plate;
    });
    if (!session) {
      var paid = state.paidRecords.find(function (item) {
        return item.plate === plate;
      });
      if (paid) {
        renderPaidReceipt(paid);
      } else {
        openModal(
          '<h2 class="modal-title">未查询到停车记录</h2>' +
          '<p class="modal-subtitle">请确认车牌号是否正确，或联系车场工作人员。</p>' +
          '<div class="status-hero"><div class="plate-number">' + escapeHtml(plate) + '</div>' +
          '<p style="color:#8a8f98;margin:8px 0 0;line-height:1.7">当前没有待缴停车费用。</p></div>' +
          '<button class="modal-action" id="unknownClose">我知道了</button>');
        document.getElementById('unknownClose').addEventListener('click', closeModal);
      }
      return;
    }

    var now = nowMs();
    var minutes = Math.max(0, Math.floor((now - session.enterAt) / 60000));
    var base = calculateBaseFee(minutes);
    var member = memberForPlate(plate);
    var freeMinutes = 0;
    var level = '';
    memberFreeUsed = false;
    if (member) {
      var levelFree = memberLevelFreeMinutes(member.level);
      var key = benefitKey(member, plate, now);
      if (levelFree > 0 && !state.benefitUsage[key]) {
        freeMinutes = levelFree;
        level = member.level;
        memberFreeUsed = true;
      }
    }
    var remainingMinutes = Math.max(0, minutes - freeMinutes);
    var afterFree = calculateBaseFee(remainingMinutes);
    var pearlAvailableYuan = 0;
    if (member && afterFree.amount > 0) {
      pearlAvailableYuan = Math.min(
        Math.floor(member.pearls / 10),
        afterFree.amount
      );
    }
    currentQuote = {
      sessionId: session.id,
      plate: plate,
      gate: session.gate || '停车场入口',
      enterAt: session.enterAt,
      minutes: minutes,
      baseFee: base.amount,
      freeMinutes: freeMinutes,
      level: level,
      feeAfterFree: afterFree.amount,
      pearlAvailableYuan: pearlAvailableYuan,
      usedFreeBenefit: memberFreeUsed
    };
    renderQuoteModal(currentQuote, false);
  }

  function renderPaidReceipt(record) {
    var html = '<h2 class="modal-title">停车缴费记录</h2>' +
      '<p class="modal-subtitle">该车辆当前没有待缴费用</p>' +
      '<div class="status-hero">' +
      '<div class="plate-number">' + escapeHtml(record.plate) + '</div>' +
      '<div class="amount"><small>¥</small>' + record.finalFee.toFixed(2) + '</div>' +
      '<div class="fee-lines">' +
      feeLine('入场时间', formatDateTime(record.enterAt)) +
      feeLine('离场时间', formatDateTime(record.leftAt)) +
      feeLine('停车时长', formatDuration(record.minutes)) +
      feeLine('支付状态', '已支付') +
      '</div></div>' +
      '<button class="modal-action" id="receiptClose">完成</button>';
    openModal(html);
    document.getElementById('receiptClose').addEventListener('click', closeModal);
  }

  function confirmPayment(quote, usePearls) {
    var now = nowMs();
    var discount = usePearls ? quote.pearlAvailableYuan : 0;
    var finalFee = Math.max(0, quote.feeAfterFree - discount);
    if (discount > 0) {
      state.member.pearls -= discount * 10;
    }
    if (quote.usedFreeBenefit) {
      state.benefitUsage[benefitKey(state.member, quote.plate, now)] = true;
    }
    state.activeSessions = state.activeSessions.filter(function (item) {
      return item.id !== quote.sessionId;
    });
    state.paidRecords.unshift({
      id: 'P' + now,
      plate: quote.plate,
      enterAt: quote.enterAt,
      leftAt: now,
      minutes: quote.minutes,
      baseFee: quote.baseFee,
      feeAfterFree: quote.feeAfterFree,
      discount: discount,
      finalFee: finalFee,
      freeMinutes: quote.freeMinutes,
      memberLevel: quote.level,
      invoiceRequested: false
    });
    if (state.paidRecords.length > 80) state.paidRecords.length = 80;
    saveState();
    renderMemberSummary();
    closeModal();
    showToast(finalFee === 0 ? '已确认出场' : '支付成功 ¥' + finalFee.toFixed(2));
    setPlateValue('苏');
  }

  function renderRecordsModal() {
    var html = '<h2 class="modal-title">缴费记录</h2>' +
      '<p class="modal-subtitle">最近完成的停车缴费</p>';
    if (!state.paidRecords.length) {
      html += '<div class="list-empty">暂无缴费记录</div>';
    } else {
      html += '<div class="record-list">';
      state.paidRecords.slice(0, 20).forEach(function (record) {
        html += '<div class="record-item"><div><strong>' + escapeHtml(record.plate) +
          '</strong><br><span>' + formatDateTime(record.leftAt) + ' · ' +
          formatDuration(record.minutes) + '</span></div><em>¥' +
          record.finalFee.toFixed(2) + '</em></div>';
      });
      html += '</div>';
    }
    openModal(html);
  }

  function renderVehiclesModal() {
    var html = '<h2 class="modal-title">我的车辆</h2>' +
      '<p class="modal-subtitle">已绑定至会员账户 ' + state.member.id + '</p>';
    state.member.boundPlates.forEach(function (plate) {
      var checked = validatePlate(plate);
      html += '<div class="vehicle-card"><div><strong>' + escapeHtml(plate) +
        '</strong><br><span>已绑定 · 可享会员停车权益</span></div>' +
        '<div class="vehicle-actions"><span class="' +
        (checked.ok ? 'bound' : 'invalid') + '">' +
        (checked.ok ? '正常' : '号段无效') + '</span>' +
        '<button class="unbind-btn" data-unbind-plate="' + escapeHtml(plate) +
        '">解绑</button></div></div>';
    });
    html += '<div class="status-hero"><div class="fee-lines" style="margin-top:0">' +
      '<div class="plate-number" style="font-size:16px;margin-bottom:10px">绑定新车牌</div>' +
      '<input id="bindVehicleInput" maxlength="8" placeholder="请输入车牌号" ' +
      'style="width:100%;height:44px;border:1px solid #dedfe2;border-radius:10px;padding:0 12px;outline:none">' +
      '</div></div>' +
      '<button class="modal-action" id="bindVehicleBtn">确认绑定</button>';
    openModal(html);
    document.getElementById('bindVehicleBtn').addEventListener('click', function () {
      var checked = validatePlate(document.getElementById('bindVehicleInput').value);
      if (!checked.ok) {
        showToast(checked.message);
        return;
      }
      if (state.member.boundPlates.indexOf(checked.plate) >= 0) {
        showToast('该车牌已绑定');
        return;
      }
      if (state.member.boundPlates.length >= 6) {
        showToast('最多绑定 6 个车牌');
        return;
      }
      state.member.boundPlates.push(checked.plate);
      saveState();
      renderVehiclesModal();
      showToast('车牌绑定成功');
    });
    document.querySelectorAll('.unbind-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        var plate = button.getAttribute('data-unbind-plate');
        state.member.boundPlates = state.member.boundPlates.filter(function (item) {
          return item !== plate;
        });
        saveState();
        renderVehiclesModal();
        showToast('已解绑 ' + plate);
      });
    });
  }

  function renderInvoiceModal() {
    var eligible = state.paidRecords.filter(function (record) {
      return record.finalFee > 0;
    });
    var html = '<h2 class="modal-title">开具发票</h2>' +
      '<p class="modal-subtitle">可开具停车服务电子发票</p>';
    if (!eligible.length) {
      html += '<div class="list-empty">暂无可开票记录</div>';
    } else {
      html += '<div class="record-list">';
      eligible.slice(0, 20).forEach(function (record) {
        html += '<div class="record-item"><div><strong>' + escapeHtml(record.plate) +
          '</strong><br><span>' + formatDateTime(record.leftAt) + ' · ¥' +
          record.finalFee.toFixed(2) + '</span></div>' +
          '<button class="invoice-btn" data-invoice-id="' + record.id + '">' +
          (record.invoiceRequested ? '已申请' : '申请开票') + '</button></div>';
      });
      html += '</div>';
    }
    openModal(html);
    document.querySelectorAll('.invoice-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.getAttribute('data-invoice-id');
        state.paidRecords.forEach(function (record) {
          if (record.id === id) record.invoiceRequested = true;
        });
        saveState();
        renderInvoiceModal();
        showToast('电子发票申请已提交');
      });
    });
  }

  function renderMonthlyModal() {
    openModal(
      '<h2 class="modal-title">月租办理</h2>' +
      '<p class="modal-subtitle">长期停车更优惠</p>' +
      '<div class="status-hero"><div class="fee-lines" style="margin-top:0">' +
      feeLine('工作日月租', '¥360 / 月') +
      feeLine('全日月租', '¥580 / 月') +
      feeLine('新能源优惠月租', '¥320 / 月') +
      '</div></div>' +
      '<button class="modal-action" id="monthlyApply">提交办理意向</button>');
    document.getElementById('monthlyApply').addEventListener('click', function () {
      closeModal();
      showToast('月租办理意向已提交');
    });
  }

  function renderAutopayModal() {
    openModal(
      '<h2 class="modal-title">免密支付</h2>' +
      '<p class="modal-subtitle">出场自动扣费，无需停车扫码</p>' +
      '<div class="status-hero"><div class="plate-number" style="font-size:17px">' +
      (state.autopay ? '已开通' : '未开通') + '</div>' +
      '<p style="color:#8a8f98;margin:8px 0 0;line-height:1.7">' +
      '开通后，车辆出场时自动按实际停车时长结算。</p></div>' +
      '<button class="modal-action" id="autopayToggle">' +
      (state.autopay ? '关闭免密支付' : '立即开通') + '</button>');
    document.getElementById('autopayToggle').addEventListener('click', function () {
      state.autopay = !state.autopay;
      saveState();
      closeModal();
      showToast(state.autopay ? '免密支付已开通' : '免密支付已关闭');
    });
  }

  function renderSupportModal() {
    openModal(
      '<h2 class="modal-title">联系客服</h2>' +
      '<p class="modal-subtitle">云栖广场停车场服务台</p>' +
      '<div class="status-hero"><div class="plate-number" style="font-size:20px">' +
      '400-000-0000</div>' +
      '<div class="fee-lines">' +
      feeLine('服务时间', '24 小时') +
      feeLine('服务内容', '车牌查询 / 缴费异常 / 发票协助') +
      '</div></div>' +
      '<button class="modal-action" id="supportClose">我知道了</button>');
    document.getElementById('supportClose').addEventListener('click', closeModal);
  }

  function handleAction(action) {
    if (action === 'records') renderRecordsModal();
    else if (action === 'vehicles') renderVehiclesModal();
    else if (action === 'invoice') renderInvoiceModal();
    else if (action === 'monthly') renderMonthlyModal();
    else if (action === 'autopay') renderAutopayModal();
    else if (action === 'support') renderSupportModal();
  }

  document.getElementById('plateHiddenInput').addEventListener('input', function (event) {
    if (event.target.value.length > (newEnergyMode ? 8 : 7)) {
      event.target.value = event.target.value.slice(0, newEnergyMode ? 8 : 7);
    }
    event.target.value = normalizePlate(event.target.value);
    renderPlateGrid();
  });

  document.getElementById('plateGrid').addEventListener('click', function (event) {
    var energy = event.target.closest ? event.target.closest('#energyModeBtn') : null;
    if (energy) {
      newEnergyMode = true;
      var input = document.getElementById('plateHiddenInput');
      input.maxLength = 8;
      input.focus();
      renderPlateGrid();
    }
  });

  document.getElementById('plateModeSwitch').addEventListener('click', function () {
    newEnergyMode = false;
    var input = document.getElementById('plateHiddenInput');
    input.maxLength = 7;
    if (input.value.length > 7) input.value = input.value.slice(0, 7);
    renderPlateGrid();
    input.focus();
  });

  document.getElementById('queryFeeBtn').addEventListener('click', queryFee);
  document.getElementById('benefitsToggle').addEventListener('click', function () {
    var panel = document.getElementById('benefitsPanel');
    panel.hidden = !panel.hidden;
  });
  document.getElementById('citySelect').addEventListener('click', function () {
    showToast('当前已开通海州市区域');
  });
  document.getElementById('headerMore').addEventListener('click', renderSupportModal);
  document.getElementById('modalMask').addEventListener('click', function (event) {
    if (event.target === document.getElementById('modalMask')) closeModal();
  });
  document.getElementById('modalClose').addEventListener('click', closeModal);

  document.querySelectorAll('.bottom-nav button').forEach(function (button) {
    button.addEventListener('click', function () {
      switchTab(button.getAttribute('data-tab'));
    });
  });

  document.querySelectorAll('[data-goto]').forEach(function (button) {
    button.addEventListener('click', function () {
      switchTab(button.getAttribute('data-goto'));
    });
  });

  document.querySelectorAll('[data-action]').forEach(function (button) {
    button.addEventListener('click', function () {
      handleAction(button.getAttribute('data-action'));
    });
  });

  loadState();
  document.getElementById('plateHiddenInput').value = '苏';
  renderPlateGrid();
  renderMemberSummary();
  switchTab('parking');
})();
