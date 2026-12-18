(function () {
  'use strict';

  var FEE = {
    freeMinutes: 30,
    unitMinutes: 30,
    price: 4,
    cap: 80,
    cycleMinutes: 1440
  };
  var STORAGE_KEY = 'lwp_parking_ops_v1';
  var sharedStore = window.LwParkStore || null;
  var WAITING_CAPACITY = 10;
  var COLUMN_COUNT = 10;
  var COLUMN_DEPTH = 5;
  var PROVINCES = '京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼';
  var REGION_LETTERS = {
    '京': 'ABCDEFGHJKLMNPQY', '津': 'ABCDEFGHJKLMNPQR', '沪': 'ABCDEFGHJKLMNPQR',
    '渝': 'ABCDEFGH', '冀': 'ABCDEFGHJKLMX', '豫': 'ABCDEFGHJKLMNPQRSUV',
    '云': 'ABCDEFGHJKLMNPQRS', '辽': 'ABCDEFGHJKLMNP', '黑': 'ABCDEFGHJKLMN',
    '湘': 'ABCDEFGHJKLMNU', '皖': 'ABCDEFGHJKLMNPQRS', '鲁': 'ABCDEFGHJKLMNPQRSUVY',
    '新': 'ABCDEFGHJKLMNP', '苏': 'ABCDEFGHJKLMNU', '浙': 'ABCDEFGHJKL',
    '赣': 'ABCDEFGHJKLM', '鄂': 'ABCDEFGHJKLMNPQRS', '桂': 'ABCDEFGHJKLMNPQR',
    '甘': 'ABCDEFGHJKLMNP', '晋': 'ABCDEFGHJKLM', '蒙': 'ABCDEFGHJKLM',
    '陕': 'ABCDEFGHJKUV', '吉': 'ABCDEFGHJK', '闽': 'ABCDEFGHJK',
    '贵': 'ABCDEFGHJ', '粤': 'ABCDEFGHJKLMNPQRSTUVWXY', '青': 'ABCDEFGH',
    '藏': 'ABCDEFGH', '川': 'ABCDEFGHJKLMNPQRSTUVW', '宁': 'ABCDE', '琼': 'ABCDE'
  };

  var state = null;
  var columnBuffers = [];
  var animating = false;
  var highlightedPlates = [];
  var movingPlates = [];
  var animationScale = 1.5;
  var skipRequested = false;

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

  function resetColumnBuffers() {
    columnBuffers = [];
    for (var i = 0; i < COLUMN_COUNT; i++) columnBuffers.push([]);
  }

  function allParkedCars() {
    var cars = [];
    for (var c = 0; c < COLUMN_COUNT; c++) {
      cars = cars.concat(state.columns[c] || []);
    }
    return cars;
  }

  function parkedCount() {
    return allParkedCars().length;
  }

  function findCarLocation(plate) {
    for (var c = 0; c < COLUMN_COUNT; c++) {
      var column = state.columns[c] || [];
      for (var i = 0; i < column.length; i++) {
        if (column[i].plate === plate) {
          return { column: c, index: i, car: column[i] };
        }
      }
    }
    return null;
  }

  function firstAvailableColumn() {
    for (var c = 0; c < COLUMN_COUNT; c++) {
      if (state.columns[c].length < COLUMN_DEPTH) return c;
    }
    return -1;
  }

  function freeSlotCount() {
    var free = 0;
    for (var c = 0; c < COLUMN_COUNT; c++) {
      free += COLUMN_DEPTH - state.columns[c].length;
    }
    return free;
  }

  function createState() {
    var current = now();
    var prefixes = ['苏A', '苏B', '苏E', '苏U', '沪A', '京A', '粤B', '浙A', '鲁A', '川A'];
    var columns = [];
    for (var c = 0; c < COLUMN_COUNT; c++) columns.push([]);
    for (var i = 0; i < 38; i++) {
      var columnIndex = Math.floor(i / COLUMN_DEPTH);
      columns[columnIndex].push({
        id: 'C' + (i + 1),
        plate: prefixes[i % prefixes.length] + String(10001 + i),
        enterAt: current - (38 - i) * 7 * 60000
      });
    }
    return {
      version: 4,
      capacity: 50,
      columns: columns,
      waiting: [],
      records: [
        { id: 'R1', plate: '苏E6D207', enterAt: current - 29 * 3600000, leaveAt: current - 26 * 3600000, seconds: 10800, amount: 20 },
        { id: 'R2', plate: '苏A12345', enterAt: current - 51 * 3600000, leaveAt: current - 48 * 3600000, seconds: 10800, amount: 20 },
        { id: 'R3', plate: '苏U12345', enterAt: current - 75 * 3600000, leaveAt: current - 73 * 3600000, seconds: 7200, amount: 12 }
      ],
      members: [
        { id: 'M001', level: 'V3', pearls: 1280, plates: ['苏E8K521', '苏A12345'] },
        { id: 'M002', level: 'V4', pearls: 860, plates: ['苏J11111', '粤B6K521'] },
        { id: 'M003', level: 'V5', pearls: 3260, plates: ['沪A8D207'] }
      ],
      nextId: 100
    };
  }

  function loadState() {
    if (sharedStore && sharedStore.load) {
      state = sharedStore.load();
      return;
    }
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && saved.version === 4 &&
          Array.isArray(saved.columns) && saved.columns.length === COLUMN_COUNT &&
          Array.isArray(saved.waiting)) {
        state = saved;
        enforceInvariants();
        saveState();
        return;
      }
    } catch (e) {}
    state = createState();
    enforceInvariants();
    saveState();
  }

  function enforceInvariants() {
    var current = now();
    // 机械车库固定为5层×10位，共50个车位。
    state.capacity = 50;
    // 停车场有空位时，便道队头必须先补位，不能出现“有空位却还有人等待”。
    var targetColumn = firstAvailableColumn();
    while (targetColumn >= 0 && state.waiting.length) {
      var next = state.waiting.shift();
      state.columns[targetColumn].push({
        id: nextId('C'),
        plate: next.plate,
        enterAt: current
      });
      targetColumn = firstAvailableColumn();
    }
  }

  function saveState() {
    if (sharedStore && sharedStore.save) {
      sharedStore.save(state);
      return;
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function nextId(prefix) {
    state.nextId = (state.nextId || 10) + 1;
    return prefix + state.nextId;
  }

  function normalizePlate(raw) {
    return String(raw || '').replace(/^\s+|\s+$/g, '').toUpperCase();
  }

  function validatePlate(raw) {
    var plate = normalizePlate(raw);
    if (!plate) return { ok: false, message: '请输入车牌号' };
    if (/\s/.test(plate)) return { ok: false, message: '车牌中不能包含空格' };
    if (PROVINCES.indexOf(plate.charAt(0)) === -1) return { ok: false, message: '省份简称不正确' };
    if ((REGION_LETTERS[plate.charAt(0)] || '').indexOf(plate.charAt(1)) === -1) {
      return { ok: false, message: '该省份没有这个发牌机关代号' };
    }
    if (plate.length === 7 && /^[A-HJ-NP-Z0-9]{5}$/.test(plate.slice(2))) {
      return { ok: true, plate: plate };
    }
    if (plate.length === 8 && /^[DF][A-HJ-NP-Z0-9]{5}$/.test(plate.slice(2))) {
      return { ok: true, plate: plate };
    }
    return { ok: false, message: '车牌格式不正确' };
  }

  function cycleFee(minutes) {
    var mins = Math.max(0, Math.floor(minutes));
    if (mins <= FEE.freeMinutes) return 0;
    var units = Math.ceil((mins - FEE.freeMinutes) / FEE.unitMinutes);
    return Math.min(units * FEE.price, FEE.cap);
  }

  function calculateFee(seconds) {
    var minutes = Math.max(0, Math.floor(seconds / 60));
    var cycles = Math.floor(minutes / FEE.cycleMinutes);
    return cycles * FEE.cap + cycleFee(minutes % FEE.cycleMinutes);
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

  async function animationPause(baseMilliseconds) {
    var remaining = Math.max(0, Math.round(baseMilliseconds * animationScale));
    while (remaining > 0 && !skipRequested) {
      var slice = Math.min(40, remaining);
      await sleep(slice);
      remaining -= slice;
    }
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
    allParkedCars().concat(state.waiting).forEach(function (car) {
      if (dateKey(car.enterAt || car.queuedAt) === today) todayIn++;
    });
    state.records.forEach(function (record) {
      if (dateKey(record.enterAt) === today) todayIn++;
      if (dateKey(record.leaveAt) === today) todayOut++;
      revenue += record.amount;
    });
    var occupied = parkedCount();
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
    var html = '';
    for (var columnIndex = 0; columnIndex < COLUMN_COUNT; columnIndex++) {
      var column = state.columns[columnIndex];
      html += '<section class="mech-column tone-' + (columnIndex % 5) +
        '"><div class="mech-column-title">' +
        String(columnIndex + 1).padStart(2, '0') + '号塔</div>' +
        '<div class="mech-column-stack">';
      for (var level = COLUMN_DEPTH; level >= 1; level--) {
        var car = column[level - 1];
        if (car) {
          var elapsed = Math.max(0, (current - car.enterAt) / 1000);
          var fee = calculateFee(elapsed);
          var top = level === column.length;
          html += '<button class="rack-slot occupied car-tone-' + (columnIndex % 5) +
            ' ' + (top ? 'top ' : '') +
            (highlightedPlates.indexOf(car.plate) >= 0 ? 'selected ' : '') +
            (movingPlates.indexOf(car.plate) >= 0 ? 'moving' : '') +
            '" data-leave="' + escapeHtml(car.plate) + '">' +
            '<span class="rack-position">' + (columnIndex + 1) + '-' + level + '</span>' +
            '<strong class="rack-plate">' + escapeHtml(car.plate) + '</strong>' +
            '<span class="rack-detail">' + formatDuration(elapsed) +
            '<br>¥' + fee.toFixed(2) + '</span>' +
            (top ? '<span class="rack-top-tag">可出库</span>' : '') +
            '</button>';
        } else {
          html += '<div class="rack-slot empty"><span class="rack-position">' +
            (columnIndex + 1) + '-' + level +
            '</span><span class="rack-empty">空位</span></div>';
        }
      }
      html += '</div></section>';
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
          (movingPlates.indexOf(car.plate) >= 0 ? ' moving' : '') +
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
    var buffered = [];
    for (var c = 0; c < COLUMN_COUNT; c++) {
      for (var i = 0; i < columnBuffers[c].length; i++) {
        buffered.push({ car: columnBuffers[c][i], column: c });
      }
    }
    document.getElementById('tempCount').textContent = buffered.length + ' 辆';
    if (!buffered.length) {
      document.getElementById('tempList').innerHTML = '<div class="empty-state">当前没有让路车辆</div>';
      return;
    }
    var html = '';
    buffered.forEach(function (entry) {
      var car = entry.car;
      html += '<div class="temp-item' +
        ' temp-tone-' + (entry.column % 5) +
        (movingPlates.indexOf(car.plate) >= 0 ? ' moving' : '') +
        '"><strong>' + escapeHtml(car.plate) +
        '</strong><small>' + (entry.column + 1) + '号塔缓冲区</small></div>';
    });
    document.getElementById('tempList').innerHTML = html;
  }

  function renderRecords() {
    function rows(list) {
      if (!list.length) return '<div class="empty-state">暂无停车记录</div>';
      var html = '<div class="record-row head"><span>车牌</span><span>入场时间</span><span>离场时间</span>' +
        '<span>停车时长</span><span>优惠</span><span>实付</span><span>状态</span></div>';
      list.forEach(function (record) {
        html += '<div class="record-row"><strong>' + escapeHtml(record.plate) +
          '</strong><span>' + formatDateTime(record.enterAt) +
          '</span><span>' + formatDateTime(record.leaveAt) +
          '</span><span>' + formatDuration(record.seconds) +
          '</span><span>普通收费</span><span class="money">¥' +
          record.amount.toFixed(2) + '</span><span>已支付</span></div>';
      });
      return html;
    }
    document.getElementById('recentRecords').innerHTML = rows(state.records.slice(0, 5));
    var all = document.getElementById('allRecords');
    if (all) all.innerHTML = rows(state.records);
  }

  function renderVehicleTables() {
    var html = '<div class="table-block"><h3>机械塔车辆（每塔独立栈，塔顶可出库）</h3><table class="data-table"><thead><tr>' +
      '<th>位置</th><th>车牌</th><th>正式入场</th><th>已停时长</th><th>应收费用</th><th>操作</th></tr></thead><tbody>';
    var current = now();
    if (!parkedCount()) html += '<tr><td colspan="6">机械塔暂无车辆</td></tr>';
    for (var c = 0; c < COLUMN_COUNT; c++) {
      var column = state.columns[c];
      for (var index = column.length - 1; index >= 0; index--) {
        var car = column[index];
        var elapsed = (current - car.enterAt) / 1000;
        html += '<tr><td>' + (c + 1) + '号塔 · 第' + (index + 1) + '层</td><td><strong>' +
          escapeHtml(car.plate) + '</strong></td><td>' + formatDateTime(car.enterAt) +
          '</td><td>' + formatDuration(elapsed) + '</td><td>¥' +
          calculateFee(elapsed).toFixed(2) + '</td><td><button data-table-leave="' +
          escapeHtml(car.plate) + '">办理离场</button></td></tr>';
      }
    }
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

  function renderAnimationStep() {
    // 动画中只更新车辆区域，避免整页重绘造成闪烁。
    renderKpis();
    renderSlots();
    renderQueue();
    renderTemp();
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
    var duplicate = allParkedCars().concat(state.waiting).some(function (car) {
      return car.plate === checked.plate;
    });
    if (duplicate) return showToast('该车牌已在停车场或便道中');
    var current = now();
    var targetColumn = firstAvailableColumn();
    if (targetColumn >= 0) {
      state.columns[targetColumn].push({ id: nextId('C'), plate: checked.plate, enterAt: current });
      setAnimationStage('park');
      setBanner(checked.plate + ' 已进入 ' + (targetColumn + 1) + '号塔第 ' +
        state.columns[targetColumn].length + '层，开始计时');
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
      } while (allParkedCars().concat(state.waiting).some(function (car) {
        return car.plate === plate;
      }));
      var targetColumn = firstAvailableColumn();
      if (targetColumn >= 0) {
        state.columns[targetColumn].push({ id: nextId('C'), plate: plate, enterAt: current });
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

  async function randomLeave10() {
    if (animating) return;
    var parkedEntries = [];
    for (var c = 0; c < COLUMN_COUNT; c++) {
      for (var i = 0; i < state.columns[c].length; i++) {
        parkedEntries.push({ car: state.columns[c][i], column: c, index: i });
      }
    }
    if (parkedEntries.length < 10) {
      return showToast('场内不足10辆，无法执行随机离场');
    }
    animating = true;
    skipRequested = false;
    movingPlates = [];
    highlightedPlates = [];
    resetColumnBuffers();
    for (var shuffle = parkedEntries.length - 1; shuffle > 0; shuffle--) {
      var swap = Math.floor(Math.random() * (shuffle + 1));
      var tempValue = parkedEntries[shuffle];
      parkedEntries[shuffle] = parkedEntries[swap];
      parkedEntries[swap] = tempValue;
    }
    var selected = parkedEntries.slice(0, 10);
    var targetByColumn = {};
    var lowestByColumn = {};
    selected.forEach(function (entry) {
      if (!targetByColumn[entry.column]) targetByColumn[entry.column] = {};
      targetByColumn[entry.column][entry.index] = true;
      highlightedPlates.push(entry.car.plate);
      if (lowestByColumn[entry.column] === undefined ||
          entry.index < lowestByColumn[entry.column]) {
        lowestByColumn[entry.column] = entry.index;
      }
    });
    var affectedColumns = Object.keys(targetByColumn).map(Number);
    setAnimationStage('park');
    setBanner('随机选中10辆：分布在 ' + affectedColumns.length +
      ' 个独立机械塔，各塔可以同时作业');
    renderAnimationStep();
    await animationPause(620);

    setAnimationStage('temp');
    var exitedCount = 0;
    var bufferedCount = 0;
    while (true) {
      movingPlates = [];
      var labels = [];
      var worked = false;
      affectedColumns.forEach(function (columnIndex) {
        var column = state.columns[columnIndex];
        var lowest = lowestByColumn[columnIndex];
        if (column.length === 0 || column.length - 1 < lowest) return;
        var originalIndex = column.length - 1;
        var car = column.pop();
        worked = true;
        if (targetByColumn[columnIndex][originalIndex]) {
          var leftAt = now();
          var seconds = Math.max(0, Math.floor((leftAt - car.enterAt) / 1000));
          var amount = calculateFee(seconds);
          state.records.unshift({
            id: nextId('R'),
            plate: car.plate,
            enterAt: car.enterAt,
            leaveAt: leftAt,
            seconds: seconds,
            amount: amount
          });
          exitedCount++;
          labels.push((columnIndex + 1) + '号塔 ' + car.plate + ' 出库 ¥' + amount.toFixed(2));
        } else {
          columnBuffers[columnIndex].push(car);
          movingPlates.push(car.plate);
          bufferedCount++;
          labels.push((columnIndex + 1) + '号塔 ' + car.plate + ' 进入缓冲区');
        }
      });
      if (!worked) break;
      setBanner('各塔并行出栈：' + labels.join('；'));
      renderAnimationStep();
      await animationPause(300);
    }
    highlightedPlates = [];

    setAnimationStage('return');
    while (true) {
      movingPlates = [];
      var restoreLabels = [];
      var restoredAny = false;
      affectedColumns.forEach(function (columnIndex) {
        if (!columnBuffers[columnIndex].length) return;
        var restored = columnBuffers[columnIndex].pop();
        state.columns[columnIndex].push(restored);
        movingPlates.push(restored.plate);
        restoreLabels.push((columnIndex + 1) + '号塔 ' + restored.plate + ' 入栈回库');
        restoredAny = true;
      });
      if (!restoredAny) break;
      setBanner('各塔并行回库：' + restoreLabels.join('；'));
      renderAnimationStep();
      await animationPause(300);
    }

    setAnimationStage('queue');
    var promotedCount = 0;
    while (state.waiting.length && firstAvailableColumn() >= 0) {
      movingPlates = [];
      var queueLabels = [];
      for (var candidate = 0; candidate < COLUMN_COUNT && state.waiting.length; candidate++) {
        if (state.columns[candidate].length >= COLUMN_DEPTH) continue;
        var next = state.waiting.shift();
        state.columns[candidate].push({ id: nextId('C'), plate: next.plate, enterAt: now() });
        movingPlates.push(next.plate);
        promotedCount++;
        queueLabels.push(next.plate + ' → ' + (candidate + 1) + '号塔');
      }
      if (!queueLabels.length) break;
      setBanner('便道并行补位：' + queueLabels.join('；'));
      renderAnimationStep();
      await animationPause(380);
    }

    setAnimationStage('');
    animating = false;
    movingPlates = [];
    skipRequested = false;
    setBanner('随机离场完成：出库 ' + exitedCount + ' 辆，临时搬运 ' +
      bufferedCount + ' 辆，便道补位 ' + promotedCount + ' 辆');
    showToast('已随机办理 ' + exitedCount + ' 辆离场');
    saveState();
    renderAll();
  }

  function showLeaveModal(plate) {
    if (animating) return;
    var location = findCarLocation(plate);
    if (!location) return;
    var car = location.car;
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
    var location = findCarLocation(plate);
    if (!location || animating) return;
    var columnIndex = location.column;
    var index = location.index;
    var column = state.columns[columnIndex];
    animating = true;
    skipRequested = false;
    movingPlates = [];
    resetColumnBuffers();
    var buffer = columnBuffers[columnIndex];
    var blockerCount = column.length - 1 - index;
    var blockerDelay = blockerCount > 20 ? 180 : (blockerCount > 8 ? 260 : 360);
    setAnimationStage(blockerCount > 0 ? 'temp' : 'exit');
    setBanner((columnIndex + 1) + '号塔独立作业，其余机械塔不受影响');
    while (column.length - 1 > index) {
      var blockerTop = column[column.length - 1];
      movingPlates = [blockerTop.plate];
      setBanner('出栈准备：' + blockerTop.plate + ' 位于' +
        (columnIndex + 1) + '号塔顶部，即将移出');
      renderAnimationStep();
      await animationPause(blockerDelay);
      var blocker = column.pop();
      buffer.push(blocker);
      movingPlates = [blocker.plate];
      setBanner('进入缓冲区：' + blocker.plate + ' 已从' +
        (columnIndex + 1) + '号塔弹出并送入专属缓冲区');
      renderAnimationStep();
      await animationPause(blockerDelay);
    }
    setAnimationStage('exit');
    var targetTop = column[column.length - 1];
    movingPlates = [targetTop.plate];
    setBanner('目标到达取车口：' + targetTop.plate + ' 位于' +
      (columnIndex + 1) + '号塔顶部，准备出库结算');
    renderAnimationStep();
    await animationPause(430);
    var car = column.pop();
    var leftAt = now();
    var seconds = Math.max(0, Math.floor((leftAt - car.enterAt) / 1000));
    var amount = calculateFee(seconds);
    state.records.unshift({
      id: nextId('R'), plate: car.plate, enterAt: car.enterAt,
      leaveAt: leftAt, seconds: seconds, amount: amount
    });
    setBanner(car.plate + ' 正式离场，实收 ¥' + amount.toFixed(2));
    renderAnimationStep();
    await animationPause(720);
    setAnimationStage('return');
    while (buffer.length) {
      var nextRestore = buffer[buffer.length - 1];
      movingPlates = [nextRestore.plate];
      setBanner('回库准备：' + nextRestore.plate + ' 从' +
        (columnIndex + 1) + '号塔缓冲区返回栈顶');
      renderAnimationStep();
      await animationPause(blockerDelay);
      var restored = buffer.pop();
      column.push(restored);
      movingPlates = [restored.plate];
      setBanner('入栈完成：' + restored.plate + ' 已按原顺序压回' +
        (columnIndex + 1) + '号塔');
      renderAnimationStep();
      await animationPause(blockerDelay);
    }
    if (state.waiting.length) setAnimationStage('queue');
    if (column.length < COLUMN_DEPTH && state.waiting.length) {
      var waitingHead = state.waiting[0];
      movingPlates = [waitingHead.plate];
      setBanner('便道队头准备：' + waitingHead.plate + ' 从队列最右端等待入库');
      renderAnimationStep();
      await animationPause(420);
      var next = state.waiting.shift();
      column.push({ id: nextId('C'), plate: next.plate, enterAt: now() });
      movingPlates = [next.plate];
      setBanner('入栈完成：' + next.plate + ' 从便道补位到' +
        (columnIndex + 1) + '号塔顶部，重新开始计时');
      renderAnimationStep();
      await animationPause(520);
    }
    saveState();
    animating = false;
    movingPlates = [];
    skipRequested = false;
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
  document.getElementById('randomLeaveBtn').addEventListener('click', randomLeave10);
  document.querySelectorAll('[data-animation-speed]').forEach(function (button) {
    button.addEventListener('click', function () {
      var mode = button.getAttribute('data-animation-speed');
      animationScale = mode === 'clear' ? 1.5 : (mode === 'normal' ? 1 : 0.55);
      document.querySelectorAll('[data-animation-speed]').forEach(function (item) {
        item.classList.toggle('active', item === button);
      });
    });
  });
  document.getElementById('skipAnimationBtn').addEventListener('click', function () {
    if (!animating) {
      showToast('当前没有正在播放的动画');
      return;
    }
    skipRequested = true;
    setBanner('正在跳过动画并完成剩余机械搬运步骤');
  });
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

  loadState();
  resetColumnBuffers();
  if (sharedStore && sharedStore.subscribe) {
    sharedStore.subscribe(function (nextState) {
      if (animating) return;
      state = nextState;
      resetColumnBuffers();
      renderAll();
    });
  }
  document.body.classList.add('overview-mode');
  renderAll();
  setInterval(renderClock, 1000);
  setInterval(function () {
    if (!animating) renderAll();
  }, 10000);
})();
