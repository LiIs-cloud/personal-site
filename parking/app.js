(function () {
  'use strict';

  // 数据层与运营管理端共用：统一读写 parking/store.js 中的共享状态。
  var store = window.LwParkStore;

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

  function loadState() {
    state = store.load();
  }

  function saveState() {
    store.save(state);
  }

  // 车主端当前会员：M001（lw）。
  function myMember() {
    return store.primaryMember(state);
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
    return store.normalizePlate(raw);
  }

  function validatePlate(raw) {
    return store.validatePlate(raw);
  }

  function calculateBaseFee(minutes) {
    return store.calculateBaseFee(minutes);
  }

  function memberLevelFreeMinutes(level) {
    return store.memberLevelFreeMinutes(level);
  }

  function memberForPlate(plate) {
    return store.findMemberByPlate(state, plate);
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
    if (pearl) pearl.textContent = myMember().pearls + ' 珑珠';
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
    var sessionLocation = store.findCarLocation(state, plate);
    var session = sessionLocation ? sessionLocation.car : null;
    if (!session) {
      var paid = state.records.find(function (item) {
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
      memberId: member ? member.id : '',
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
    var paidAmount = Number(record.amount != null ? record.amount : (record.finalFee || 0));
    var durationMinutes = record.minutes != null
      ? record.minutes
      : Math.floor((record.seconds || 0) / 60);
    var html = '<h2 class="modal-title">停车缴费记录</h2>' +
      '<p class="modal-subtitle">该车辆当前没有待缴费用</p>' +
      '<div class="status-hero">' +
      '<div class="plate-number">' + escapeHtml(record.plate) + '</div>' +
      '<div class="amount"><small>¥</small>' + paidAmount.toFixed(2) + '</div>' +
      '<div class="fee-lines">' +
      feeLine('入场时间', formatDateTime(record.enterAt)) +
      feeLine('离场时间', formatDateTime(record.leaveAt)) +
      feeLine('停车时长', formatDuration(durationMinutes)) +
      feeLine('支付状态', '已支付') +
      '</div></div>' +
      '<button class="modal-action" id="receiptClose">完成</button>';
    openModal(html);
    document.getElementById('receiptClose').addEventListener('click', closeModal);
  }

  function confirmPayment(quote, usePearls) {
    var now = nowMs();
    var location = store.findCarLocation(state, quote.plate);
    // 车主端打开缴费弹窗期间，管理端可能已经办理了该车离场：以共享数据为准重新校验。
    if (!location) {
      closeModal();
      showToast('该车辆已离场或记录已更新，请重新查询');
      return;
    }
    var member = store.findMemberById(state, quote.memberId) || memberForPlate(quote.plate);
    var discount = usePearls ? quote.pearlAvailableYuan : 0;
    var finalFee = Math.max(0, quote.feeAfterFree - discount);
    if (discount > 0 && member) {
      member.pearls -= discount * 10;
    }
    if (quote.usedFreeBenefit && member) {
      state.benefitUsage[benefitKey(member, quote.plate, now)] = true;
    }
    // 缴费成功后车辆离场：从场内栈移除，并让便道队头按顺序补位（补位后重新计时）。
    state.columns[location.column].splice(location.index, 1);
    while (state.waiting.length) {
      var targetColumn = store.findFirstAvailableColumn(state);
      if (targetColumn < 0) break;
      var nextCar = state.waiting.shift();
      state.columns[targetColumn].push({
        id: store.nextId(state, 'C'),
        plate: nextCar.plate,
        enterAt: now
      });
    }
    var seconds = Math.max(0, Math.floor((now - quote.enterAt) / 1000));
    state.records.unshift({
      id: store.nextId(state, 'R'),
      plate: quote.plate,
      enterAt: quote.enterAt,
      leaveAt: now,
      seconds: seconds,
      minutes: quote.minutes,
      amount: finalFee,
      baseFee: quote.baseFee,
      feeAfterFree: quote.feeAfterFree,
      discount: discount,
      finalFee: finalFee,
      freeMinutes: quote.freeMinutes,
      memberLevel: quote.level,
      invoiceRequested: false,
      paidBy: 'customer'
    });
    if (state.records.length > 200) state.records.length = 200;
    saveState();
    renderMemberSummary();
    closeModal();
    showToast(finalFee === 0 ? '已确认出场' : '支付成功 ¥' + finalFee.toFixed(2));
    setPlateValue('苏');
  }

  function renderRecordsModal() {
    var html = '<h2 class="modal-title">缴费记录</h2>' +
      '<p class="modal-subtitle">最近完成的停车缴费</p>';
    if (!state.records.length) {
      html += '<div class="list-empty">暂无缴费记录</div>';
    } else {
      html += '<div class="record-list">';
      state.records.slice(0, 20).forEach(function (record) {
        var amount = Number(record.amount != null ? record.amount : (record.finalFee || 0));
        var durationMinutes = record.minutes != null
          ? record.minutes
          : Math.floor((record.seconds || 0) / 60);
        html += '<div class="record-item"><div><strong>' + escapeHtml(record.plate) +
          '</strong><br><span>' + formatDateTime(record.leaveAt) + ' · ' +
          formatDuration(durationMinutes) + '</span></div><em>¥' +
          amount.toFixed(2) + '</em></div>';
      });
      html += '</div>';
    }
    openModal(html);
  }

  function renderVehiclesModal() {
    var member = myMember();
    var html = '<h2 class="modal-title">我的车辆</h2>' +
      '<p class="modal-subtitle">已绑定至会员账户 ' + member.id + '</p>';
    member.plates.forEach(function (plate) {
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
      if (member.plates.indexOf(checked.plate) >= 0) {
        showToast('该车牌已绑定');
        return;
      }
      if (member.plates.length >= 6) {
        showToast('最多绑定 6 个车牌');
        return;
      }
      member.plates.push(checked.plate);
      saveState();
      renderVehiclesModal();
      showToast('车牌绑定成功');
    });
    document.querySelectorAll('.unbind-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        var plate = button.getAttribute('data-unbind-plate');
        member.plates = member.plates.filter(function (item) {
          return item !== plate;
        });
        saveState();
        renderVehiclesModal();
        showToast('已解绑 ' + plate);
      });
    });
  }

  function renderInvoiceModal() {
    var eligible = state.records.filter(function (record) {
      return Number(record.amount != null ? record.amount : (record.finalFee || 0)) > 0;
    });
    var html = '<h2 class="modal-title">开具发票</h2>' +
      '<p class="modal-subtitle">可开具停车服务电子发票</p>';
    if (!eligible.length) {
      html += '<div class="list-empty">暂无可开票记录</div>';
    } else {
      html += '<div class="record-list">';
      eligible.slice(0, 20).forEach(function (record) {
        var amount = Number(record.amount != null ? record.amount : (record.finalFee || 0));
        html += '<div class="record-item"><div><strong>' + escapeHtml(record.plate) +
          '</strong><br><span>' + formatDateTime(record.leaveAt) + ' · ¥' +
          amount.toFixed(2) + '</span></div>' +
          '<button class="invoice-btn" data-invoice-id="' + record.id + '">' +
          (record.invoiceRequested ? '已申请' : '申请开票') + '</button></div>';
      });
      html += '</div>';
    }
    openModal(html);
    document.querySelectorAll('.invoice-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.getAttribute('data-invoice-id');
        state.records.forEach(function (record) {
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

  // 管理端办理入场/离场后，车主端在同一浏览器里自动刷新会员信息与查询数据。
  store.subscribe(function (freshState) {
    state = freshState;
    renderMemberSummary();
  });

  loadState();
  document.getElementById('plateHiddenInput').value = '苏';
  renderPlateGrid();
  renderMemberSummary();
  switchTab('parking');
})();
