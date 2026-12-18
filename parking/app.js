// Author: lw
// GitHub Pages上的停车场浏览器演示，规则与C++核心保持一致。

(function () {
  'use strict';

  var CONFIG = {
    capacity: 6,
    waitingCapacity: 10,
    freeMinutes: 30,
    unitMinutes: 30,
    pricePerUnit: 4,
    capAmount: 80,
    cycleMinutes: 1440
  };
  var STORAGE_KEY = 'lw_parking_site_v1';
  var PROVINCES = '京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼';

  var stack = [];
  var waiting = [];
  var records = [];
  var clock = 8 * 60;
  var lastActionHtml = '还没有操作记录';

  function normalizePlate(raw) {
    return String(raw || '').replace(/^\s+|\s+$/g, '').toUpperCase();
  }

  function validatePlate(raw) {
    var plate = normalizePlate(raw);
    if (!plate) return { ok: false, msg: '请输入车牌号' };
    if (/\s/.test(plate)) return { ok: false, msg: '车牌中不能包含空格' };
    if (PROVINCES.indexOf(plate.charAt(0)) === -1) {
      return { ok: false, msg: '首位应为省份简称' };
    }
    var regionPattern = /^[A-HJ-NP-Z]$/;
    var serialPattern = /^[A-HJ-NP-Z0-9]+$/;
    if (!regionPattern.test(plate.charAt(1)) || !serialPattern.test(plate.slice(2))) {
      return { ok: false, msg: '地区字母或号牌序号不合法' };
    }
    if (plate.length === 7) return { ok: true, plate: plate };
    if (plate.length === 8 && (plate.charAt(2) === 'D' || plate.charAt(2) === 'F')) {
      return { ok: true, plate: plate };
    }
    return { ok: false, msg: '仅支持7位普通号牌或8位小型新能源号牌' };
  }

  function formatClock(minutes) {
    var m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
    var hh = Math.floor(m / 60);
    var mm = m % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  function cycleFee(minutes) {
    var m = Math.max(0, Math.floor(minutes));
    if (m <= CONFIG.freeMinutes) {
      return { billableMinutes: 0, units: 0, rawAmount: 0, amount: 0 };
    }
    var billable = m - CONFIG.freeMinutes;
    var units = Math.ceil(billable / CONFIG.unitMinutes);
    var raw = units * CONFIG.pricePerUnit;
    return {
      billableMinutes: billable,
      units: units,
      rawAmount: raw,
      amount: Math.min(raw, CONFIG.capAmount)
    };
  }

  function calcFee(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    var fullCycles = Math.floor(total / CONFIG.cycleMinutes);
    var remainder = total % CONFIG.cycleMinutes;
    var remainderBill = cycleFee(remainder);
    return {
      minutes: total,
      fullCycles: fullCycles,
      remainderMinutes: remainder,
      billableMinutes: remainderBill.billableMinutes,
      units: remainderBill.units,
      rawAmount: remainderBill.rawAmount,
      amount: fullCycles * CONFIG.capAmount + remainderBill.amount
    };
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        clock: clock,
        stack: stack,
        waiting: waiting,
        records: records
      }));
    } catch (e) {}
  }

  function seed() {
    stack = [];
    waiting = [];
    records = [];
    clock = 8 * 60;
    arriveInternal('苏E8K521');
    advance(5);
    arriveInternal('苏E6D207');
    advance(20);
    arriveInternal('苏E7T330');
  }

  function restore() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Array.isArray(saved.stack) && Array.isArray(saved.waiting)) {
        clock = typeof saved.clock === 'number' ? saved.clock : 480;
        stack = saved.stack;
        waiting = saved.waiting;
        records = saved.records || [];
        return;
      }
    } catch (e) {}
    seed();
    save();
  }

  function advance(minutes) {
    clock += Number(minutes) || 0;
    render();
    save();
  }

  function arrives(rawPlate) {
    var checked = validatePlate(rawPlate);
    if (!checked.ok) {
      showLast('<strong>入场失败：</strong>' + checked.msg);
      return;
    }
    var plate = checked.plate;
    var duplicate = stack.some(function (c) { return c.plate === plate; }) ||
      waiting.some(function (c) { return c.plate === plate; });
    if (duplicate) {
      showLast('<strong>入场失败：</strong>' + plate + ' 已在停车场或便道中');
      return;
    }
    arriveInternal(plate);
    save();
    render();
  }

  function arriveInternal(plate) {
    if (stack.length < CONFIG.capacity) {
      stack.push({ plate: plate, enterAt: clock });
      showLast('<strong>' + plate + '</strong> 入场，停入车位 ' +
        stack.length + '，正式开始计时');
    } else if (waiting.length < CONFIG.waitingCapacity) {
      waiting.push({ plate: plate, queuedAt: clock });
      showLast('<strong>' + plate + '</strong> 满场进入便道，排在第 ' +
        waiting.length + ' 位，等待期间不收费');
    } else {
      showLast('<strong>系统已满：</strong>' + plate + ' 无法入场');
    }
  }

  function showLast(html) {
    lastActionHtml = html;
    var node = document.getElementById('lastAction');
    if (node) node.innerHTML = html;
  }

  function leave(plate) {
    var index = -1;
    stack.forEach(function (car, i) {
      if (car.plate === plate) index = i;
    });
    if (index >= 0) {
      var car = stack[index];
      var blockers = stack.slice(index + 1);
      var moved = blockers.slice().reverse().map(function (item) {
        return item.plate;
      });
      var restored = blockers.map(function (item) {
        return item.plate;
      });
      var minutes = clock - car.enterAt;
      var bill = calcFee(minutes);
      stack.splice(index, 1);

      var promoted = [];
      while (stack.length < CONFIG.capacity && waiting.length > 0) {
        var next = waiting.shift();
        stack.push({ plate: next.plate, enterAt: clock });
        promoted.push(next.plate + ' → 车位 ' + stack.length);
      }
      records.push({
        plate: plate,
        enterAt: car.enterAt,
        leftAt: clock,
        minutes: minutes,
        amount: bill.amount
      });
      if (records.length > 50) records.shift();

      var html = '<strong>' + plate + ' 离场结算</strong><br>' +
        '停车 ' + minutes + ' 分钟，实付 <span class="fee">¥' +
        bill.amount.toFixed(2) + '</span>';
      if (bill.fullCycles > 0) {
        html += '<br>完整24小时周期 ' + bill.fullCycles + ' 个，每周期最高80元';
      }
      if (moved.length) {
        html += '<br><span class="sequence">让路：' + moved.join(' → ') +
          ' 进入辅助栈</span>';
        html += '<br><span class="sequence">恢复：' + restored.join(' → ') +
          ' 按原顺序返回</span>';
      }
      if (promoted.length) {
        html += '<br><span class="sequence">便道补位：' +
          promoted.join('，') + '</span>';
      }
      showLast(html);
      save();
      render();
      return;
    }

    var waitIndex = -1;
    waiting.forEach(function (car, i) {
      if (car.plate === plate) waitIndex = i;
    });
    if (waitIndex >= 0) {
      waiting.splice(waitIndex, 1);
      showLast('<strong>' + plate + '</strong> 取消便道排队，不收取费用');
      save();
      render();
    }
  }

  function render() {
    document.getElementById('clock').textContent = formatClock(clock);
    document.getElementById('ruleLine').textContent =
      '免费 ' + CONFIG.freeMinutes + ' 分钟 · ' + CONFIG.pricePerUnit +
      ' 元/' + CONFIG.unitMinutes + ' 分钟 · 每24小时封顶 ' +
      CONFIG.capAmount + ' 元';
    document.getElementById('counts').textContent =
      '场内 ' + stack.length + '/' + CONFIG.capacity +
      ' · 便道 ' + waiting.length + '/' + CONFIG.waitingCapacity;

    var slotsHtml = '';
    for (var position = CONFIG.capacity; position >= 1; position--) {
      var car = stack[position - 1];
      var isTop = car && position === stack.length;
      slotsHtml += '<div class="slot ' + (car ? 'occupied ' : '') +
        (isTop ? 'top' : '') + '"' +
        (car ? ' data-plate="' + car.plate + '"' : '') + '>' +
        '<div class="slot-no">车位 ' + position + '</div>' +
        (car
          ? '<div class="slot-plate">' + car.plate + '</div>' +
            '<div class="slot-time">' + formatClock(car.enterAt) + ' 入场</div>' +
            (isTop ? '<div class="slot-exit">栈顶 / 出口侧</div>' : '')
          : '<div class="slot-empty">空车位</div>') +
        '</div>';
    }
    document.getElementById('slots').innerHTML = slotsHtml;

    var waitingHtml = '';
    if (!waiting.length) {
      waitingHtml = '<div class="empty">便道当前为空</div>';
    } else {
      waiting.forEach(function (car, index) {
        waitingHtml += '<div class="wait-item" data-plate="' + car.plate + '">' +
          '<div><span class="wait-pos">第 ' + (index + 1) + ' 位</span>' +
          '<strong>' + car.plate + '</strong></div>' +
          '<div class="wait-time">' + formatClock(car.queuedAt) + ' 开始排队</div>' +
          '</div>';
      });
    }
    document.getElementById('waiting').innerHTML = waitingHtml;
    document.getElementById('lastAction').innerHTML = lastActionHtml;
  }

  document.getElementById('arriveBtn').addEventListener('click', function () {
    var input = document.getElementById('plateInput');
    arrives(input.value);
    input.value = '';
  });

  document.getElementById('plateInput').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') document.getElementById('arriveBtn').click();
  });

  document.getElementById('resetBtn').addEventListener('click', function () {
    seed();
    save();
    showLast('演示数据已重置为三辆示例车');
    render();
  });

  document.querySelectorAll('[data-advance]').forEach(function (button) {
    button.addEventListener('click', function () {
      advance(Number(button.getAttribute('data-advance')));
    });
  });

  document.getElementById('slots').addEventListener('click', function (event) {
    var slot = event.target.closest ? event.target.closest('.slot.occupied') : null;
    if (slot) leave(slot.getAttribute('data-plate'));
  });

  document.getElementById('waiting').addEventListener('click', function (event) {
    var item = event.target.closest ? event.target.closest('.wait-item') : null;
    if (item) leave(item.getAttribute('data-plate'));
  });

  restore();
  render();
})();
