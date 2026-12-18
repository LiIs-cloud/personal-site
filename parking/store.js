// Author: lw
// 线上管理端（/parking/admin/）与车主端（/parking/）共用的一份数据存储。
// 两个页面同源（同一域名、同一端口），因此共享同一个 localStorage 键；
// 任一页面修改数据后，另一个已打开的页面通过 storage 事件自动刷新。
(function (global) {
  'use strict';

  var STORAGE_KEY = 'lwp_parking_shared_v1';
  // 统一前两个页面各自使用的旧键，首次加载新数据时清理掉，避免出现两套数据。
  var LEGACY_KEYS = ['lwp_parking_ops_v1', 'lwp_parking_commercial_v1'];
  var WAITING_CAPACITY = 10;
  // 与管理端「云栖机械停车库」一致：固定 5 层 × 10 位 = 50 个机械车位。
  var FIXED_CAPACITY = 50;
  var FEE = {
    freeMinutes: 30,
    unitMinutes: 30,
    pricePerUnit: 4,
    capAmount: 80,
    cycleMinutes: 1440
  };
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

  function nowMs() {
    return Date.now();
  }

  function createSeedState() {
    var current = nowMs();
    var prefixes = ['苏A', '苏B', '苏E', '苏U', '沪A', '京A', '粤B', '浙A', '鲁A', '川A'];
    var stack = [];
    var i;
    // 38 辆普通演示车，入场时间都早于下面的会员车，保证会员车位于栈顶（取车层）。
    for (i = 0; i < 38; i++) {
      stack.push({
        id: 'C' + (i + 1),
        plate: prefixes[i % prefixes.length] + String(10001 + i),
        enterAt: current - (700 + (37 - i) * 10) * 60000
      });
    }
    // 与会员绑定车牌对应的 4 辆演示车，停放时长分别对应当前计费档位。
    var specials = [
      { plate: '粤B6K521', minutes: 690 },
      { plate: '苏J11111', minutes: 318 },
      { plate: '苏E8K521', minutes: 126 },
      { plate: '苏A12345', minutes: 42 }
    ];
    for (i = 0; i < specials.length; i++) {
      stack.push({
        id: 'C' + (39 + i),
        plate: specials[i].plate,
        enterAt: current - specials[i].minutes * 60000
      });
    }
    // 栈底（车位1）最早入场，栈顶（取车口）最新入场。
    stack.sort(function (a, b) { return a.enterAt - b.enterAt; });

    return {
      version: 1,
      capacity: FIXED_CAPACITY,
      stack: stack,
      waiting: [],
      records: [
        {
          id: 'R1', plate: '苏E6D207',
          enterAt: current - 29 * 3600000, leaveAt: current - 26 * 3600000,
          seconds: 10800, minutes: 180, amount: 20,
          baseFee: 20, feeAfterFree: 20, discount: 0,
          freeMinutes: 0, memberLevel: '', invoiceRequested: false
        },
        {
          id: 'R2', plate: '苏A12345',
          enterAt: current - 51 * 3600000, leaveAt: current - 48 * 3600000,
          seconds: 10800, minutes: 180, amount: 20,
          baseFee: 20, feeAfterFree: 20, discount: 0,
          freeMinutes: 0, memberLevel: '', invoiceRequested: false
        },
        {
          id: 'R3', plate: '苏U12345',
          enterAt: current - 75 * 3600000, leaveAt: current - 73 * 3600000,
          seconds: 7200, minutes: 120, amount: 12,
          baseFee: 12, feeAfterFree: 12, discount: 0,
          freeMinutes: 0, memberLevel: '', invoiceRequested: false
        }
      ],
      members: [
        { id: 'M001', name: 'lw', level: 'V3', pearls: 1280, plates: ['苏E8K521', '苏A12345'] },
        { id: 'M002', name: '', level: 'V4', pearls: 860, plates: ['苏J11111', '粤B6K521'] },
        { id: 'M003', name: '', level: 'V5', pearls: 3260, plates: ['沪A8D207'] }
      ],
      benefitUsage: {},
      autopay: false,
      nextId: 1000
    };
  }

  function isValidState(saved) {
    return !!(saved && saved.version === 1 &&
      Array.isArray(saved.stack) && saved.stack.length <= FIXED_CAPACITY &&
      Array.isArray(saved.waiting) &&
      Array.isArray(saved.records) && Array.isArray(saved.members) &&
      saved.benefitUsage && typeof saved.benefitUsage === 'object');
  }

  function save(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  // 保证：场内车辆不超容量；有空位时便道队头必须先补位。
  function enforceInvariants(state) {
    var changed = false;
    var current = nowMs();
    // 机械车库固定 5 层 × 10 位 = 50 个车位。
    if (state.capacity !== FIXED_CAPACITY) {
      state.capacity = FIXED_CAPACITY;
      changed = true;
    }
    while (state.stack.length < state.capacity && state.waiting.length) {
      var next = state.waiting.shift();
      state.stack.push({
        id: nextId(state, 'C'),
        plate: next.plate,
        enterAt: current
      });
      changed = true;
    }
    return changed;
  }

  function load() {
    var state = null;
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (isValidState(saved)) state = saved;
      }
    } catch (e) {}
    if (!state) {
      state = createSeedState();
      save(state);
      for (var i = 0; i < LEGACY_KEYS.length; i++) {
        try { global.localStorage.removeItem(LEGACY_KEYS[i]); } catch (e) {}
      }
    } else if (enforceInvariants(state)) {
      save(state);
    }
    return state;
  }

  function nextId(state, prefix) {
    state.nextId = (state.nextId || 1000) + 1;
    return prefix + state.nextId;
  }

  function normalizePlate(raw) {
    return String(raw || '').replace(/^\s+|\s+$/g, '').toUpperCase();
  }

  function validatePlate(raw) {
    var plate = normalizePlate(raw);
    if (!plate) return { ok: false, message: '请输入车牌号' };
    if (/\s/.test(plate)) return { ok: false, message: '车牌中不能包含空格' };
    if (PROVINCES.indexOf(plate.charAt(0)) === -1) {
      return { ok: false, message: '省份简称不正确' };
    }
    if ((REGION_LETTERS[plate.charAt(0)] || '').indexOf(plate.charAt(1)) === -1) {
      return { ok: false, message: '该省份没有这个发牌机关代号' };
    }
    var serialPattern = /^[A-HJ-NP-Z0-9]+$/;
    if (plate.length === 7 && serialPattern.test(plate.slice(2))) {
      return { ok: true, plate: plate, kind: 'ordinary' };
    }
    if (plate.length === 8 && (plate.charAt(2) === 'D' || plate.charAt(2) === 'F') &&
        serialPattern.test(plate.slice(3))) {
      return { ok: true, plate: plate, kind: 'new-energy' };
    }
    return { ok: false, message: '车牌格式不正确' };
  }

  function cycleFee(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    if (total <= FEE.freeMinutes) {
      return { billableMinutes: 0, units: 0, rawAmount: 0, amount: 0 };
    }
    var billable = total - FEE.freeMinutes;
    var units = Math.ceil(billable / FEE.unitMinutes);
    var raw = units * FEE.pricePerUnit;
    return {
      billableMinutes: billable,
      units: units,
      rawAmount: raw,
      amount: Math.min(raw, FEE.capAmount)
    };
  }

  function calculateBaseFee(minutes) {
    var total = Math.max(0, Math.floor(minutes));
    var fullCycles = Math.floor(total / FEE.cycleMinutes);
    var remainderMinutes = total % FEE.cycleMinutes;
    var remainder = cycleFee(remainderMinutes);
    return {
      minutes: total,
      fullCycles: fullCycles,
      remainderMinutes: remainderMinutes,
      billableMinutes: remainder.billableMinutes,
      units: remainder.units,
      rawAmount: remainder.rawAmount,
      amount: fullCycles * FEE.capAmount + remainder.amount
    };
  }

  function calculateFee(seconds) {
    return calculateBaseFee(Math.floor(Math.max(0, seconds) / 60)).amount;
  }

  function memberLevelFreeMinutes(level) {
    if (level === 'V3') return 120;
    if (level === 'V4') return 180;
    if (level === 'V5') return 360;
    return 0;
  }

  function findMemberByPlate(state, plate) {
    for (var i = 0; i < state.members.length; i++) {
      var member = state.members[i];
      if ((member.plates || []).indexOf(plate) >= 0) return member;
    }
    return null;
  }

  function findMemberById(state, id) {
    for (var i = 0; i < state.members.length; i++) {
      if (state.members[i].id === id) return state.members[i];
    }
    return null;
  }

  // 车主端代表的当前会员：固定为 M001（界面文案“当前账户：lw · 会员编号 M001”）。
  function primaryMember(state) {
    return findMemberById(state, 'M001') || state.members[0];
  }

  // 监听另一个标签页的修改（storage 事件）以及从后台切回页面时刷新。
  function subscribe(callback) {
    try {
      global.addEventListener('storage', function (event) {
        if (event.key === STORAGE_KEY || event.key === null) callback(load());
      });
    } catch (e) {}
    try {
      global.document.addEventListener('visibilitychange', function () {
        if (!global.document.hidden) callback(load());
      });
    } catch (e) {}
  }

  global.LwParkStore = {
    STORAGE_KEY: STORAGE_KEY,
    FEE: FEE,
    WAITING_CAPACITY: WAITING_CAPACITY,
    FIXED_CAPACITY: FIXED_CAPACITY,
    load: load,
    save: save,
    subscribe: subscribe,
    nextId: nextId,
    normalizePlate: normalizePlate,
    validatePlate: validatePlate,
    cycleFee: cycleFee,
    calculateBaseFee: calculateBaseFee,
    calculateFee: calculateFee,
    memberLevelFreeMinutes: memberLevelFreeMinutes,
    findMemberByPlate: findMemberByPlate,
    findMemberById: findMemberById,
    primaryMember: primaryMember
  };
})(window);
