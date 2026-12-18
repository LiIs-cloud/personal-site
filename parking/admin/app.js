(function () {
  'use strict';

  // 数据层与车主缴费端共用：统一读写 parking/store.js 中的共享状态。
  var store = window.LwParkStore;
  var WAITING_CAPACITY = store.WAITING_CAPACITY;

  var state = null;
  var tempStack = [];
  var animating = false;

  function now() { return Date.now(); }

  function dateKey(timestamp) {
    var date = new Date(timestamp);
    return date.getFullYear() + '-' +
      String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0');
  }

  function formatDateTime(timestamp) {
    var date = new Date(timestamp);
    return date.getFullYear() + '-' +
      String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0') + ' ' +
      String(date.getHours()).padStart(2, '0') + ':' +
      String(date.getMinutes()).padStart(2, '0');
  }

  function formatDuration(seconds) {
    var minutes = Math.max(0, Math.floor(seconds / 60));
    var hours = Math.floor(minutes / 60);
    var mins = minutes % 60;
    return hours > 0
      ? hours + '小时' + (mins > 0 ? mins + '分' : '')
      : mins + '分钟';
  }

  function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function loadState() {
    state = store.load();
  }

  function saveState() {
    store.save(state);
  }

  function nextId(prefix) {
    return store.nextId(state, prefix);
  }

  function validatePlate(raw) {
    return store.validatePlate(raw);
  }

  function calculateFee(seconds) {
    return store.calculateFee(seconds);
  }

  function showToast(message) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () { toast.hidden = true; }, 2200);
  }

  function setBanner(message) {
    document.getElementById('actionBanner').textContent = message;
  }

  function setAnimationStage(stage) {
    document.querySelectorAll('.animation-flow span').forEach(function (item) {
      item.classList.toggle('active', item.getAttribute('data-stage') === stage);
    });
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function renderClock() {
    document.getElementById('clockText').textContent = formatDateTime(now()) + ':' +
      String(new Date().getSeconds()).padStart(2, '0');
  }

  function renderKpis() {
    var current = now();
    var today = dateKey(current);
    var todayIn = 0;
    var todayOut = 0;
    var revenue = 0;
    state.stack.concat(state.waiting).forEach(function (car) {
      if (dateKey(car.enterAt || car.queuedAt) === today) todayIn++;
    });
    state.records.forEach(function (record) {
      if (dateKey(record.enterAt) === today) todayIn++;
      if (dateKey(record.leaveAt) === today) todayOut++;
      revenue += record.amount;
    });
    var occupied = state.stack.length;
    var empty = state.capacity - occupied;
    document.getElementById('capacitySummary').textContent =
      '机械车位 ' + state.capacity + ' 个 · 便道 ' + WAITING_CAPACITY + ' 辆';
    document.getElementById('flowValue').textContent =
      '入场 ' + todayIn + ' / 离场 ' + todayOut;
    document.getElementById('emptyValue').textContent = empty + ' 辆';
    document.getElementById('occupiedHint').textContent = '已占用 ' + occupied + ' 辆';
    document.getElementById('revenueValue').textContent = '¥' + revenue.toFixed(2);
    document.getElementById('recordCount').textContent = '共 ' + state.records.length + ' 笔停车记录';
  }

  function renderSlots() {
    var current = now();
    function slotHtml(position) {
      var car = state.stack[position - 1];
      var top = car && position === state.stack.length;
      if (car) {
        var elapsed = Math.max(0, (current - car.enterAt) / 1000);
        var fee = calculateFee(elapsed);
        return '<button class="rack-slot occupied ' + (top ? 'top' : '') +
          '" data-leave="' + escapeHtml(car.plate) + '">' +
          '<span class="rack-position">P' + position + '</span>' +
          '<strong class="rack-plate">' + escapeHtml(car.plate) + '</strong>' +
          '<span class="rack-detail">停车 ' + formatDuration(elapsed) +
          '<br>应收 ¥' + fee.toFixed(2) + '</span>' +
          (top ? '<span class="rack-top-tag">取车口</span>' : '') +
          '</button>';
      }
      return '<div class="rack-slot empty"><span class="rack-position">--</span>' +
        '<span class="rack-empty">空机械车位</span></div>';
    }
    var cells = [];
    // 栈顶到栈底展开：最新进场车辆从5层最上面第一格开始排列。
    for (var position = state.stack.length; position >= 1; position--) {
      cells.push(slotHtml(position));
    }
    for (var empty = state.stack.length; empty < state.capacity; empty++) {
      cells.push(slotHtml(0));
    }
    var levels = Math.max(1, Math.ceil(state.capacity / 10));
    var html = '';
    for (var levelIndex = 0; levelIndex < levels; levelIndex++) {
      var levelNumber = levels - levelIndex;
      var start = levelIndex * 10;
      var levelCells = cells.slice(start, start + 10);
      html += '<section class="mech-level">' +
        '<div class="mech-level-title"><strong>' + levelNumber + 'F</strong>' +
        '<span>' +
        (levelIndex === 0
          ? '取车层 / 栈顶'
          : (levelIndex === levels - 1 ? '底层 / 栈底' : '机械停车层')) +
        '</span></div><div class="mech-cell-grid">' +
        levelCells.join('') + '</div></section>';
    }
    var stackGrid = document.getElementById('stackGrid');
    stackGrid.classList.toggle('animating', animating);
    stackGrid.innerHTML = html;
  }

  function renderQueue() {
    var current = now();
    document.getElementById('queueCount').textContent =
      state.waiting.length + ' / ' + WAITING_CAPACITY;
    var html = '';
    // 从左侧队尾排到右侧队头，保证补位车辆永远从最右边进入机械塔。
    for (var slotIndex = WAITING_CAPACITY - 1; slotIndex >= 0; slotIndex--) {
      if (slotIndex < state.waiting.length) {
        var car = state.waiting[slotIndex];
        html += '<button class="queue-slot occupied ' +
          (slotIndex === 0 ? 'head' : '') +
          '" data-cancel="' + escapeHtml(car.plate) + '">' +
          '<span class="queue-order">第 ' + (slotIndex + 1) + ' 位' +
          (slotIndex === 0 ? ' · 队头' : '') + '</span>' +
          '<strong>' + escapeHtml(car.plate) + '</strong>' +
          '<small>等候 ' +
          formatDuration(Math.max(0, (current - car.queuedAt) / 1000)) +
          '</small></button>';
      } else {
        html += '<div class="queue-slot empty"><span>等待位</span></div>';
      }
    }
    document.getElementById('queueList').innerHTML = html;
  }

  function renderTemp() {
    document.getElementById('tempCount').textContent = tempStack.length + ' 辆';
    if (!tempStack.length) {
      document.getElementById('tempList').innerHTML = '<div class="empty-state">当前没有让路车辆</div>';
      return;
    }
    var html = '';
    tempStack.slice().reverse().forEach(function (car) {
      html += '<div class="temp-item"><strong>' + escapeHtml(car.plate) +
        '</strong><small>辅助栈中</small></div>';
    });
    document.getElementById('tempList').innerHTML = html;
  }

  function renderRecords() {
    function rows(list) {
      if (!list.length) return '<div class="empty-state">暂无停车记录</div>';
      var html = '<div class="record-row head"><span>车牌</span><span>入场时间</span><span>离场时间</span>' +
        '<span>停车时长</span><span>优惠</span><span>实付</span><span>状态</span></div>';
      list.forEach(function (record) {
        var discountLabel = record.discount > 0 ? '珑珠抵扣'
          : (record.freeMinutes > 0 ? '会员减免' : '普通收费');
        html += '<div class="record-row"><strong>' + escapeHtml(record.plate) +
          '</strong><span>' + formatDateTime(record.enterAt) +
          '</span><span>' + formatDateTime(record.leaveAt) +
          '</span><span>' + formatDuration(record.seconds) +
          '</span><span>' + discountLabel + '</span><span class="money">¥' +
          Number(record.amount || 0).toFixed(2) + '</span><span>已支付</span></div>';
      });
      return html;
    }
    document.getElementById('recentRecords').innerHTML = rows(state.records.slice(0, 5));
    var all = document.getElementById('allRecords');
    if (all) all.innerHTML = rows(state.records);
  }

  function renderVehicleTables() {
    var html = '<div class="table-block"><h3>场内车辆（栈底 → 栈顶）</h3><table class="data-table"><thead><tr>' +
      '<th>位置</th><th>车牌</th><th>正式入场</th><th>已停时长</th><th>应收费用</th><th>操作</th></tr></thead><tbody>';
    var current = now();
    if (!state.stack.length) html += '<tr><td colspan="6">场内暂无车辆</td></tr>';
    state.stack.forEach(function (car, index) {
      var elapsed = (current - car.enterAt) / 1000;
      html += '<tr><td>车位 ' + (index + 1) + '</td><td><strong>' + escapeHtml(car.plate) +
        '</strong></td><td>' + formatDateTime(car.enterAt) + '</td><td>' + formatDuration(elapsed) +
        '</td><td>¥' + calculateFee(elapsed).toFixed(2) + '</td><td><button data-table-leave="' +
        escapeHtml(car.plate) + '">办理离场</button></td></tr>';
    });
    html += '</tbody></table></div><div class="table-block"><h3>便道等候队列</h3><table class="data-table"><thead><tr>' +
      '<th>顺序</th><th>车牌</th><th>开始排队</th><th>已等候</th><th>操作</th></tr></thead><tbody>';
    if (!state.waiting.length) html += '<tr><td colspan="5">便道暂无车辆</td></tr>';
    state.waiting.forEach(function (car, index) {
      html += '<tr><td>第 ' + (index + 1) + ' 位</td><td><strong>' + escapeHtml(car.plate) +
        '</strong></td><td>' + formatDateTime(car.queuedAt) + '</td><td>' +
        formatDuration((current - car.queuedAt) / 1000) + '</td><td><button data-table-cancel="' +
        escapeHtml(car.plate) + '">取消排队</button></td></tr>';
    });
    html += '</tbody></table></div>';
    document.getElementById('vehicleTables').innerHTML = html;
  }

  function renderMembers() {
    var html = '';
    state.members.forEach(function (member) {
      var free = member.level === 'V3' ? '2 小时' : member.level === 'V4' ? '3 小时' : '6 小时';
      html += '<article class="member-card"><div class="level">' + member.level +
        '</div><h3>会员 ' + member.id + '</h3><p>绑定车牌：' + member.plates.join('、') +
        '</p><p>珑珠余额可用于停车费抵扣，每10珑珠抵1元。</p><strong>' + free +
        '免费停车</strong></article>';
    });
    document.getElementById('memberGrid').innerHTML = html;
  }

  function renderAll() {
    renderClock();
    renderKpis();
    renderSlots();
    renderQueue();
    renderTemp();
    renderRecords();
    renderVehicleTables();
    renderMembers();
  }

  function openModal(html) {
    document.getElementById('modalContent').innerHTML = html;
    document.getElementById('modalMask').hidden = false;
  }
  function closeModal() {
    document.getElementById('modalMask').hidden = true;
    document.getElementById('modalContent').innerHTML = '';
  }

  function arrive() {
    if (animating) return;
    var checked = validatePlate(document.getElementById('plateInput').value);
    if (!checked.ok) return showToast(checked.message);
    var duplicate = state.stack.concat(state.waiting).some(function (car) {
      return car.plate === checked.plate;
    });
    if (duplicate) return showToast('该车牌已在停车场或便道中');
    var current = now();
    if (state.stack.length < state.capacity) {
      state.stack.push({ id: nextId('C'), plate: checked.plate, enterAt: current });
      setAnimationStage('park');
      setBanner(checked.plate + ' 已进入停车场，停放于车位 ' + state.stack.length + '，开始计时');
      showToast('车辆入场成功');
    } else if (state.waiting.length < WAITING_CAPACITY) {
      state.waiting.push({ id: nextId('W'), plate: checked.plate, queuedAt: current });
      setAnimationStage('queue');
      setBanner(checked.plate + ' 遇到满场，进入便道第 ' + state.waiting.length + ' 位，等待期间不计费');
      showToast('车辆进入便道等候');
    } else {
      return showToast('停车场和便道均已满');
    }
    document.getElementById('plateInput').value = '';
    saveState();
    renderAll();
    setTimeout(function () { setAnimationStage(''); }, 700);
  }

  function batchArrive() {
    if (animating) return;
    var current = now();
    var added = 0;
    var queued = 0;
    for (var i = 0; i < 20; i++) {
      var serial;
      var plate;
      do {
        serial = 50000 + (state.nextId % 40000);
        plate = '苏A' + String(serial).slice(-5);
        state.nextId++;
      } while (state.stack.concat(state.waiting).some(function (car) {
        return car.plate === plate;
      }));
      if (state.stack.length < state.capacity) {
        state.stack.push({ id: nextId('C'), plate: plate, enterAt: current });
        added++;
      } else if (state.waiting.length < WAITING_CAPACITY) {
        state.waiting.push({ id: nextId('W'), plate: plate, queuedAt: current });
        queued++;
      } else {
        break;
      }
    }
    saveState();
    setAnimationStage(queued > 0 ? 'queue' : 'park');
    setBanner('批量登记完成：进入停车场 ' + added +
      ' 辆，进入便道 ' + queued + ' 辆');
    showToast('已批量登记 ' + (added + queued) + ' 辆');
    renderAll();
    setTimeout(function () { setAnimationStage(''); }, 700);
  }

  function showLeaveModal(plate) {
    if (animating) return;
    var index = state.stack.findIndex(function (car) { return car.plate === plate; });
    if (index < 0) return;
    var car = state.stack[index];
    var elapsed = Math.max(0, (now() - car.enterAt) / 1000);
    var fee = calculateFee(elapsed);
    openModal('<h2>办理离场</h2><p>确认车辆离场后，将按栈顺序完成让路与恢复。</p>' +
      '<div class="fee-box"><div class="plate">' + escapeHtml(car.plate) +
      '</div><div class="amount">¥' + fee.toFixed(2) + '</div><div class="fee-lines">' +
      '<div class="fee-line"><span>入场时间</span><strong>' + formatDateTime(car.enterAt) + '</strong></div>' +
      '<div class="fee-line"><span>停车时长</span><strong>' + formatDuration(elapsed) + '</strong></div>' +
      '<div class="fee-line"><span>应收费用</span><strong>¥' + fee.toFixed(2) + '</strong></div>' +
      '</div></div><button class="modal-primary" id="confirmLeave">确认离场并结算</button>' +
      '<button class="modal-secondary" id="cancelLeave">取消</button>');
    document.getElementById('cancelLeave').onclick = closeModal;
    document.getElementById('confirmLeave').onclick = function () {
      closeModal();
      leaveFromStack(plate);
    };
  }

  async function leaveFromStack(plate) {
    var index = state.stack.findIndex(function (car) { return car.plate === plate; });
    if (index < 0 || animating) return;
    animating = true;
    tempStack = [];
    var blockerCount = state.stack.length - 1 - index;
    var moveDelay = blockerCount > 20 ? 55 : (blockerCount > 8 ? 120 : 420);
    setAnimationStage(blockerCount > 0 ? 'temp' : 'exit');
    while (state.stack.length - 1 > index) {
      var blocker = state.stack.pop();
      tempStack.push(blocker);
      setBanner('让路：' + blocker.plate + ' 从停车场驶入临时辅助栈');
      renderAll();
      await sleep(moveDelay);
    }
    setAnimationStage('exit');
    var car = state.stack.pop();
    var leftAt = now();
    var seconds = Math.max(0, Math.floor((leftAt - car.enterAt) / 1000));
    var amount = calculateFee(seconds);
    state.records.unshift({
      id: nextId('R'), plate: car.plate, enterAt: car.enterAt,
      leaveAt: leftAt, seconds: seconds, minutes: Math.floor(seconds / 60),
      amount: amount, baseFee: amount, feeAfterFree: amount, discount: 0,
      freeMinutes: 0, memberLevel: '', invoiceRequested: false, paidBy: 'admin'
    });
    setBanner(car.plate + ' 正式离场，实收 ¥' + amount.toFixed(2));
    renderAll();
    await sleep(650);
    setAnimationStage('return');
    while (tempStack.length) {
      var restored = tempStack.pop();
      state.stack.push(restored);
      setBanner('恢复：' + restored.plate + ' 按原顺序返回停车场');
      renderAll();
      await sleep(moveDelay);
    }
    if (state.waiting.length) setAnimationStage('queue');
    while (state.stack.length < state.capacity && state.waiting.length) {
      var next = state.waiting.shift();
      state.stack.push({ id: nextId('C'), plate: next.plate, enterAt: now() });
      setBanner('补位：便道队头 ' + next.plate + ' 进入停车场，重新开始计时');
      renderAll();
      await sleep(480);
    }
    saveState();
    animating = false;
    setAnimationStage('');
    setBanner('离场结算完成，车辆数据已保存');
    renderAll();
  }

  function cancelWaitingModal(plate) {
    if (animating) return;
    openModal('<h2>取消便道排队</h2><p>车辆 ' + escapeHtml(plate) +
      ' 当前在便道等候，取消排队不产生停车费用。</p>' +
      '<button class="modal-primary" id="confirmCancelWait">确认取消排队</button>' +
      '<button class="modal-secondary" id="cancelWaitBack">返回</button>');
    document.getElementById('cancelWaitBack').onclick = closeModal;
    document.getElementById('confirmCancelWait').onclick = function () {
      setAnimationStage('queue');
      state.waiting = state.waiting.filter(function (car) { return car.plate !== plate; });
      saveState();
      closeModal();
      setBanner(plate + ' 已取消便道排队，不收取费用');
      showToast('已取消排队');
      renderAll();
      setTimeout(function () { setAnimationStage(''); }, 700);
    };
  }

  document.querySelectorAll('.side-nav button').forEach(function (button) {
    button.addEventListener('click', function () {
      var section = button.getAttribute('data-section');
      document.querySelectorAll('.side-nav button').forEach(function (item) {
        item.classList.toggle('active', item === button);
      });
      document.querySelectorAll('.dashboard-section').forEach(function (panel) {
        panel.classList.toggle('active', panel.id === 'section-' + section);
      });
      document.body.classList.toggle('overview-mode', section === 'overview');
      var names = { overview: '停车场运营中心', vehicles: '车辆管理', members: '会员中心', records: '收费记录', rates: '费率规则' };
      document.getElementById('pageHeading').textContent = names[section];
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  document.querySelectorAll('[data-section-link]').forEach(function (button) {
    button.addEventListener('click', function () {
      var target = document.querySelector('.side-nav button[data-section="' + button.getAttribute('data-section-link') + '"]');
      if (target) target.click();
    });
  });

  document.getElementById('arriveBtn').addEventListener('click', arrive);
  document.getElementById('batchArriveBtn').addEventListener('click', batchArrive);
  document.getElementById('plateInput').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') arrive();
  });
  document.getElementById('stackGrid').addEventListener('click', function (event) {
    var target = event.target.closest('[data-leave]');
    if (target) showLeaveModal(target.getAttribute('data-leave'));
  });
  document.getElementById('queueList').addEventListener('click', function (event) {
    var target = event.target.closest('[data-cancel]');
    if (target) cancelWaitingModal(target.getAttribute('data-cancel'));
  });
  document.getElementById('vehicleTables').addEventListener('click', function (event) {
    var leave = event.target.closest('[data-table-leave]');
    var cancel = event.target.closest('[data-table-cancel]');
    if (leave) showLeaveModal(leave.getAttribute('data-table-leave'));
    if (cancel) cancelWaitingModal(cancel.getAttribute('data-table-cancel'));
  });
  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('modalMask').addEventListener('click', function (event) {
    if (event.target === document.getElementById('modalMask')) closeModal();
  });

  // 车主缴费端在同一浏览器里完成缴费后，管理端通过 storage 事件自动刷新。
  store.subscribe(function (freshState) {
    if (animating) return;
    state = freshState;
    renderAll();
  });

  loadState();
  document.body.classList.add('overview-mode');
  renderAll();
  setInterval(renderClock, 1000);
  setInterval(function () {
    if (!animating) renderAll();
  }, 10000);
})();
