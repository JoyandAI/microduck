/* OpenMicroDuck 控制台中英切换（v3.14，2026-11-23）
 *
 * 独立模块：只做「界面文案中↔英 + 导航栏按钮」，不碰摄像头/推流配置。
 * 安装：同目录 install.sh（会往 nginx 注入 <script src=/i18n.js>，并把本文件放到 /var/www/duck/）。
 *
 * 工作方式：词典整段匹配 → 子串替换 → 整段元素替换（带 <kbd>/<code> 的长文案）；
 * 按钮插在 header 的 <nav> 里、「日志」右边（克隆现有 <a> 节点，样式和等距完全一致）；
 * 默认语言按浏览器（zh-* 中文，其它英文），点过之后存 localStorage。
 */
(function () {
  'use strict';

  var KEY = 'duckLang';
  var lang = 'zh';
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'zh') {
      lang = saved;
    } else {
      lang = /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
    }
  } catch (e) {}

  /* ---------- 文本节点词典（整段精确匹配） ---------- */
  var DICT = {
    /* 顶栏 / 导航 */
    '局域网控制': 'LAN control',
    '零点标定': 'Zero calibration',
    '单颗舵机': 'Single servo',
    '进程日志': 'Process logs',
    '控制': 'Control',
    '标定': 'Calibrate',
    '舵机': 'Servo',
    '日志': 'Logs',

    /* 控制页 */
    '动作': 'Actions',
    '起立': 'Stand up',
    '开始行走': 'Start walking',
    '回到站姿': 'Return to stance',
    '速度归零': 'Zero speed',
    '卸力': 'Release torque',
    '行走': 'Walking',
    '前进': 'Forward',
    '侧移': 'Strafe',
    '转向': 'Turn',
    '技能': 'Skills',
    '翻滚': 'Roll over',
    '坐下 / 站起': 'Sit / Stand',
    '左踢': 'Left kick',
    '右踢': 'Right kick',
    '捡起': 'Pick up',
    '鸭子叫': 'Quack',
    '让机器人叫一声': 'Make the duck quack',
    '头和嘴': 'Head and mouth',
    '颈俯仰': 'Neck pitch',
    '头俯仰': 'Head pitch',
    '头偏航': 'Head yaw',
    '头滚转': 'Head roll',
    '嘴': 'Mouth',
    '姿态与状态': 'Pose and status',
    '倾角': 'Tilt',
    '策略': 'Policy',
    '安全': 'Safety',
    '重力': 'Gravity',
    '循环': 'Loop',
    '电池': 'Battery',
    '电机': 'Motors',
    '指令': 'Command',
    '限制': 'Limits',
    '关节': 'Joints',
    '实际': 'Actual',
    '目标': 'Target',
    '偏差': 'Error',
    '躯干俯仰和滚转': 'Torso pitch and roll',

    /* 关节名（robotd 状态流里带的中文） */
    '左髋偏航': 'Left hip yaw',
    '左髋滚转': 'Left hip roll',
    '左髋俯仰': 'Left hip pitch',
    '左膝': 'Left knee',
    '左踝': 'Left ankle',
    '右髋偏航': 'Right hip yaw',
    '右髋滚转': 'Right hip roll',
    '右髋俯仰': 'Right hip pitch',
    '右膝': 'Right knee',
    '右踝': 'Right ankle',

    /* 标定页 */
    '串口': 'Serial port',
    '端口': 'Port',
    '连接': 'Connect',
    '断开': 'Disconnect',
    '扫描': 'Scan',
    '步骤': 'Steps',
    '开始标定': 'Start calibration',
    '进入标定': 'Enter calibration',
    '运行到默认位置': 'Go to default pose',
    '试摆站姿': 'Try stance',
    '保存为默认站姿': 'Save as default stance',
    '设为默认站姿': 'Set as default stance',
    '退出': 'Exit',

    /* 9 一键设0位（标定页 15 路批量设 0 位；旧名“一键中位校准”保留兼容） */
    '一键中位校准': 'Calibrate all centers',
    '一键设0位': 'Set all zeros',
    '全部关节': 'All joints',
    '把当前 15 路位置一次写成 0 位（中位 2048），不会移动关节':
      'Write the current 15 positions as zero (centre 2048) in one go; no joint moves',
    '把 15 路当前位置都设为 0 位（不会移动关节）':
      'Set all 15 current positions to zero (no joint moves)',
    '还没有连接串口。请先点上面的“连接”，再一键中位校准。':
      'The serial port is not connected. Press Connect above, then calibrate all centers.',
    '还没有连接串口。请先点上面的“连接”，再一键设0位。':
      'The serial port is not connected. Press Connect above, then set all zeros.',
    '没有读到关节列表，无法一键校准。':
      'Could not read the joint list; nothing was calibrated.',
    '没有读到关节列表，无法一键设0位。':
      'Could not read the joint list; nothing was zeroed.',
    '一键中位校准正在进行，请稍候。':
      'Calibrating all centers is already running.',
    '一键设0位正在进行，请稍候。':
      'Setting all zeros is already running.',
    '一键中位校准完成：15 路都写成了 0 位（2048）。':
      'All 15 joints are now zeroed at centre 2048.',
    '一键设0位完成：15 路都写成了 0 位（2048）。':
      'All 15 joints are now zeroed at centre 2048.',

    /* 10 导航栏「关机」按钮（EN/中文 右边 + 二次确认框） */
    '电源': 'Power',
    '关机': 'Power off',
    '关闭开发板电源': 'Power off the board',
    '确认关机': 'Confirm power off',
    '这一步会执行 sudo poweroff，关闭开发板。请先停止机器人动作并保存数据；如果正在标定，也会立即中断。':
      'This runs sudo poweroff and shuts down the board. Stop the robot and save your work first; an ongoing calibration will also be interrupted.',
    '如果机器人正在站立，断电后会倒下，请先让它坐下或扶住。':
      'If the robot is standing, it will fall when power is cut; sit it down or hold it first.',
    '点「确认关机」后立即执行，页面会断开。':
      'Press Power off to shut down immediately; this page will disconnect.',
    '正在关机…': 'Powering off…',
    '命令已发送。开发板电源灯熄灭后即可断电；下次使用需要重新上电。':
      'Command sent. Wait for the power LED to go out; power the board on again to use it.',
    '关机请求失败：': 'Power-off request failed: ',
    '连接中断，开发板可能正在关机。请看电源灯确认。':
      'Connection lost. The board may be powering off; check the power LED.',
    '关闭': 'Close',
    '取消': 'Cancel',

    /* 舵机页 */
    '这一颗': 'This servo',
    '读取': 'Read',
    '上力矩': 'Torque on',
    '卸力矩': 'Torque off',
    '位置': 'Position',
    '角度': 'Angle',
    '电压': 'Voltage',
    '温度': 'Temperature',
    '负载': 'Load',
    '力矩': 'Torque',
    '走到位置': 'Go to position',
    '原始位置': 'Raw position',
    '写入': 'Write',
    '位置环增益': 'Position loop gains',
    '设 0 位': 'Set zero',
    '继续': 'Resume',
    '还没扫描。': 'Not scanned yet.',
    '选择串口后连接。': 'Pick a serial port to connect.',
    '开': 'On',
    '关': 'Off',
    '修改 ID': 'Change ID',
    '新 ID': 'New ID',
    'HD1910 出厂位置环是 KP 32、KD 40。这两个寄存器在掉电后不一定还在，要长期改需要再写 EEPROM。':
      'The HD1910 ships with position loop KP 32 / KD 40. These registers do not necessarily survive a power cycle; write the EEPROM if you need them to persist.',
    '写的是 EEPROM。总线上只能有当前这一个 ID。200 留给总线上的 IMU，不能用。标准 ID：左腿 20–24，头颈嘴 30–34，右腿 10–14。':
      'Written to EEPROM. Only the servo connected right now may use this ID; 200 is reserved for the IMU on the bus and must not be used. Standard IDs: left leg 20-24, head 30-34, right leg 10-14.',

    /* 日志页 */
    '未跟随': 'Not following',
    '进程': 'Processes',
    '过滤': 'Filter',
    '流': 'Stream',
    '条数': 'Lines',
    '包含': 'Contains',
    '过滤文字': 'Filter text',
    '刷新': 'Refresh',
    '跟随': 'Follow',
    '暂停': 'Pause',
    '清空': 'Clear',
    '全部': 'All',
    '已暂停': 'Paused',

    /* 运行期状态 */
    '正在连接…': 'Connecting…',
    '正在连接 robotd…': 'Connecting to robotd…',
    '已连接': 'Connected',
    '已断开': 'Disconnected',
    '未连接': 'Not connected',
    '正在重连': 'Reconnecting',
    '连接失败': 'Connection failed',
    '还没连上': 'Not connected yet',
    '没有应答': 'No response',
    '被拒绝': 'Rejected',
    '拒绝': 'Rejected',
    '确定卸力': 'Release torque?',
    '机器人会倒下': 'The robot will fall',
    '卸力后如果没人扶着': 'If nobody is holding the robot,',
    '倒下': 'will fall',
    '正常': 'OK',
    '失败': 'Failed',
    '请求失败': 'Request failed',
    '请求超时': 'Request timed out',
    '网络错误': 'Network error',
    '超时': 'Timed out',
    '已发出': 'Sent',
    '无': 'None',
    '没有说明': 'No detail',
    '读不到页面信息': 'cannot read page info',
    '接口版本': 'API version',
    '和 robotd 的连接断了，正在重连…': 'The connection to robotd dropped, reconnecting…',
    '错过': 'Missed',
    '和': 'and',
    '俯仰': 'pitch',
    '滚转': 'roll',
    '停止': 'Stop',
    '开始': 'Start',
    '保存': 'Save',
    '取消': 'Cancel',
    '确定': 'Confirm',

    /* 摄像头模块 */
    '摄像头': 'Camera',    '重新连接': 'Reconnect',
    '已自动连接': 'Connected automatically',
    '已重新加载': 'Reloaded',
    '连接中…': 'Connecting…',
    '信令已连，协商中…': 'Signalling connected, negotiating…',
    '协商完成，等待画面…': 'Negotiated, waiting for video…',
    '没有视频流': 'No video stream',
    '信令断开': 'Signalling disconnected',
    '会话结束': 'Session ended'
  };

  /* 文本节点被 <span> 切碎、只能子串替换的 */
  var SUB = [
    ['侧移', 'Strafe'],
    ['前进', 'Forward'],
    ['转向', 'Turn'],
    ['倾角', 'Tilt']
  ];

  /* 整段元素替换：textContent 含 needle 就整段换掉（保留 <kbd>/<code>） */
  var BLOCKS = [
    ['松开摇杆回到零',
      'Release the joystick to return to zero. Keys <kbd>W</kbd><kbd>S</kbd> forward, ' +
      '<kbd>A</kbd><kbd>D</kbd> strafe, <kbd>Q</kbd><kbd>E</kbd> turn, space zeroes the speed. ' +
      'A full deflection is about 0.3 m/s and 1.5 rad/s. Velocity commands stop when this page is closed or backgrounded.'],
    ['角度来自 robotd',
      'Angles come from the robotd state stream, the same numbers as <code>robotctl monitor</code>. ' +
      'A full error bar is about 11°.'],
    ['起立会给所有关节上力矩',
      'Stand up applies torque to every joint and moves to the stance pose in about two seconds, so put the robot on a stand or hold it first. ' +
      'Only after Start walking does the joystick below make it walk. Release torque cuts power to the joints and the robot will fall if nobody holds it.'],
    ['这些和手柄上的动作是同一条指令',
      'These are the same commands the gamepad sends. Start walking first. Holding Roll over keeps rolling.'],
    ['头的四个数是弧度',
      'Head values are radians, roughly ±1. Mouth: 0 closed, 1 open.'],
    ['这一页直接写舵机总线。先执行',
      'This page writes the servo bus directly. Run <code>sudo systemctl stop robotd</code> first, and start it again afterwards. ' +
      'Setting the zero position writes the current position as encoder centre 2048 and stores it in the servo. Put the joint at its mechanical zero before pressing.'],
    ['连接串口后开始',
      'Connect the serial port to start. Calibration sets KP=32, KD=40 and moves all 15 joints to 2048 first. ' +
      'Joints must be stiff for the position to be accurate.'],
    ['拖动滑条只改这一路',
      'Dragging a slider changes only that joint, in encoder units 0-4095. Put the joint at its mechanical zero, then press Set zero. ' +
      'Green means it was already set since this page was opened. Leaving the page releases torque and restores KP 32 / KD 40; ' +
      'a zero already written to the servo is not cleared. Go to default pose moves to <code>policy.home</code> in <code>robotd.toml</code>, ' +
      'or the built-in stance if unset; that pose is only accurate once the zero is set.'],
    ['这一页直接写舵机总线，和 robotd',
      'This page writes the servo bus directly and cannot share the serial port with robotd. Run <code>sudo systemctl stop robotd</code> ' +
      'on the robot first, and <code>sudo systemctl start robotd</code> afterwards. Leave only one servo on the bus when changing IDs. ' +
      'For joint angles and body pose while walking, use the Control page.'],
    ['2048 大约是 0',
      '2048 is roughly 0°. Writing enables torque on this servo, at about 800 steps/s with a 50% torque limit. Hold the leg when it is mounted.'],
    ['systemd 把各',
      'systemd collects each service stdout/stderr into the journal. Pick a process, or watch all of them.'],
    ['robotd、padd、mediad',
      'robotd, padd, mediad, btd, configd, updaterd and tofd go through journalctl. If webd was started from a terminal, this page shows ' +
      'its own tracing on stderr directly, without the journal.'],
    ['stdout 是 journal',
      'In the journal, stdout is PRIORITY 5-7 and stderr is 0-4. Rust tracing writes to stderr by default, so robotd WARN/ERROR lines are ' +
      'on stderr; the bus check line <code>read crc</code> is on stdout.'],
    ['画面来自 mediad',
      'Video comes from mediad over WebRTC. If the screen stays black, press Reconnect.']
  ];

  /* 带变量的动态文案：先整段词典，再走这些规则（顺序＝优先级，长的放前面） */
  var RULES = [
    /* ---- 2026-11-23 新镜像（robotd 接口版本 17）新增的首页动态文案 ----
       姿态卡标题行 `倾角 9.3° · 俯仰 9.3° · 滚转 0.1°`：原来只会被 SUB 把「倾角」
       换成 Tilt，后半段还是中文；这里整句一次翻完（兼容已经被替换成 Tilt 的情况）。
       循环卡 `50.0 Hz · 错过 131`：v17 去掉了「次」，旧规则 /^错过\s*(\d+)\s*次$/ 匹配不上。 */
    [/^(?:倾角|Tilt)\s*(.+?)\s*·\s*俯仰\s*(.+?)\s*·\s*滚转\s*(.+)$/,
      'Tilt $1 · Pitch $2 · Roll $3'],
    [/^(.*?)\s*·\s*错过\s*(\d+)$/, '$1 · Missed $2'],

    /* ---- 舵机页整句（带 ID/位置变量；必须排在下面的通用前缀规则之前） ---- */
    [/^串口已打开。先扫描，或直接读取当前 ID。$/, 'Serial port open. Scan first, or read the current ID directly.'],
    [/^串口已断开。?$/, 'Serial port closed.'],
    [/^在线：(.+)$/, 'Online: $1'],
    [/^已读取 ID (\d+)$/, 'Read servo $1'],
    [/^已写入目标 (-?\d+)$/, 'Target $1 written'],
    [/^已写入 KP\/KD$/, 'KP/KD written'],
    [/^ID (\d+) 将走到 (-?\d+)，并打开力矩。扶好了吗？$/,
      'Servo $1 will move to $2 and enable torque. Is the leg supported?'],
    [/^把 ID (\d+) 改成 (\d+)？总线上只能有这一颗，而且这是 EEPROM。$/,
      'Change servo ID $1 to $2? Only this servo may be on the bus, and this writes EEPROM.'],
    [/^ID 已改为 (\d+)。下拉框请改选新 ID 再读。$/,
      'ID changed to $1. Pick the new ID in the dropdown and read again.'],

    /* ---- 标定页动态消息（calibrate.js 自己拼的） ---- */
    [/^把「(.+?)」当前位置（(.+?)）写成 0 位？这一步保存在舵机里。$/,
      'Write the current position ($2) of "$1" as zero? This is stored in the servo.'],
    [/^(.+?) 的 0 位已写成 (\d+)$/, '$1 zero written as $2'],
    [/^(.+?) 正在走到默认位置\s*(\d+)$/, '$1 moving to default position $2'],
    [/^标定已开始/, 'Calibration started: KP=32, KD=40, target 2048. Put the joint at mechanical zero, then press Set zero.'],
    [/^十五路正在走到站姿默认位置/, 'All 15 joints are moving to the default stance'],
    [/^正在走到默认位置\s*(\S*)$/, 'Moving to default position $1'],

    /* ---- 12 设为默认站姿（保留按钮 + 二次确认） ---- */
    [/^已写入 (.+?)。重新启动 robotd 后，站姿和策略零点都会用这组角度。$/,
      'Saved to $1. Restart robotd and the stance and policy zero will use these angles.'],
    [/^把当前十五路位置写成默认站姿/, 'Write the current 15 positions as the default stance'],
    [/^站姿和策略零点都会用这组角度/, 'The stance and the policy zero will both use these angles'],
    [/^策略的观测零点也会跟着变/, 'The policy observation zero follows too'],
    [/^保存后要重新启动/, 'Restart robotd after saving'],
    [/^这一步保存在舵机里/, 'This is stored in the servo'],
    [/^摆到机械零位后设/, 'Put the joint at mechanical zero, then press Set zero'],
    [/^增益恢复为\s*(.*)$/, 'Gains restored to $1'],
    [/^力矩已卸/, 'Torque released'],
    [/^串口已打开/, 'Serial port open'],
    [/^串口已断开/, 'Serial port closed'],
    [/^可以开始标定/, 'Ready to calibrate'],
    [/^已退出/, 'Exited'],

    /* ---- 9 一键中位校准（按钮/确认框之外，页面消息是动态拼接的） ---- */
    [/^正在校准 (\d+)\/(\d+)：(.+)…$/, 'Calibrating $1/$2: $3…'],
    [/^已校准 (\d+)\/(\d+) 路；(.+)（ID (\d+)）失败：(.*)$/,
      'Zeroed $1/$2 joints; $3 (ID $4) failed: $5'],
    [/^一键中位校准完成：(\d+) 路都写成了 0 位（2048）。$/,
      'All $1 joints are now zeroed at centre 2048.'],
    [/^已停止：完成 (\d+)\/(\d+) 路。$/, 'Stopped: $1/$2 joints done.'],
    [/^校准中 (\d+)\/(\d+)$/, 'Calibrating $1/$2'],
    [/^编码器\s*(.*)$/, 'Encoder $1'],
    [/^关机请求失败：(.*)$/, 'Power-off request failed: $1'],
    [/^到默认\s*(\d+)$/, 'To default $1'],
    [/^卸力后如果没人扶着[，,]?机器人会倒下。?$/, 'If nobody is holding the robot, it will fall.'],
    [/^卸力后如果没人扶着[，,]?(.*)$/, 'If nobody is holding the robot, $1'],
    [/^错过\s*(\d+)\s*次$/, 'Missed $1'],
    [/^(\d+)\s*颗在线$/, '$1 online'],

    /* ---- 舵机页动态消息（servo.js） ---- */
    [/^下拉框请改选新/, 'Pick the new ID in the dropdown'],
    [/^总线上只能有这一颗/, 'Only this servo may be on the bus'],
    [/^没有舵机应答/, 'No servo responded'],
    [/^或直接读取当前/, 'or read the current value directly'],
    [/^先扫描/, 'Scan first'],
    [/^已改为\s*(.*)$/, 'Changed to $1'],
    [/^将走到\s*(.*)$/, 'Moving to $1'],
    [/^已写入目标/, 'Target written'],
    [/^已读取/, 'Read OK'],
    [/^力矩已打开/, 'Torque on'],
    [/^力矩已关掉/, 'Torque off'],
    [/^在线/, 'online'],

    /* ---- 日志页（logs.js） ---- */
    [/^已停止跟随/, 'Stopped following'],
    [/^停止跟随/, 'Stop following'],
    [/^正在跟随/, 'Following'],
    [/^跟随中/, 'Following'],
    [/^跟随出错/, 'Follow error'],
    [/^跟随断开/, 'Follow disconnected'],
    [/^读不到进程列表/, 'Cannot read the process list'],
    [/^已停在最后一条/, 'Stopped at the last line'],
    [/^正在读取/, 'Reading'],

    /* ---- app.js 的状态消息：`robotd 接口版本 17`、`起立已发出`、`起立被拒绝：…` ---- */
    [/^(.+?)\s*接口版本\s*(.+)$/, '$1 API version $2'],
    [/^(.+?)已发出$/, '$1 sent'],
    [/^(.+?)被拒绝[：:](.*)$/, '$1 refused: $2'],
    [/^(.+?)失败[：:](.*)$/, '$1 failed: $2'],

    /* ---- 通用动态文案 ---- */
    /* 标定页滑条的 aria-label：`左髋偏航 位置` → `Left hip yaw position` */
    [/^(.+?)\s+位置$/, '$1 position'],
    [/^倾角\s*(.*)$/, 'Tilt $1'],
    [/^已连接\s*(.*)$/, 'Connected $1'],
    [/^正在重连\s*(.*)$/, 'Reconnecting $1'],
    /* 带参数的必须排在通配的 /^连接失败/ 前面，否则会被它先吃掉 */
    [/^连接失败（已重试 (\d+) 次）：(.*)$/, 'Connection failed after $1 attempts: $2'],
    [/^连接中…（第 (\d+) 次）$/, 'Connecting… (attempt $1)'],
    [/^连接失败\s*(.*)$/, 'Connection failed $1'],
    [/^协商失败: (.*)$/, 'Negotiation failed: $1'],
    /* 舵机下拉：`20 · 左髋偏航` → `20 · Left hip yaw` */
    [/^(\d+)\s*·\s*(.+)$/, '$1 · {name}'],
    /* 日志页：`已显示 123 条（robotd）` */
    [/^已显示 (\d+) 条（(.*)）$/, 'Showing $1 lines ($2)'],
    /* app.js 的错误前缀 */
    [/^读不到页面信息：(.*)$/, 'Cannot read page info: $1'],
    [/^读取失败：(.*)$/, 'Read failed: $1'],
    [/^请求失败(.*)$/, 'Request failed$1']
  ];

  function trName(s) {
    var k = s.replace(/^\s+|\s+$/g, '');
    return DICT[k] || k;
  }

  /* 只查词典、不再走规则：用于把规则捕获到的片段（如 $1/$2）也翻一下 */
  function trPart(s) {
    if (!s) return '';
    var k = s.replace(/^\s+|\s+$/g, '');
    return DICT[k] || s;
  }

  function tr(s) {
    if (!s || !/[\u4e00-\u9fff]/.test(s)) return s;
    var k = s.replace(/^\s+|\s+$/g, '');
    if (DICT[k]) return s.replace(k, DICT[k]);
    for (var r = 0; r < RULES.length; r++) {
      var m = k.match(RULES[r][0]);
      if (m) {
        var out = RULES[r][1].replace(/\$(\d+)/g, function (_, n) {
          return trPart(m[Number(n)] || '');
        }).replace('{name}', m[2] ? trName(m[2]) : '');
        return s.replace(k, out);
      }
    }
    for (var i = 0; i < SUB.length; i++) {
      if (s.indexOf(SUB[i][0]) >= 0) return s.split(SUB[i][0]).join(SUB[i][1]);
    }
    return s;
  }

  /* 中文模式下，webd 有些错误是英文原文（例如串口独占锁失败）。
     这里只翻 #message / .msg 里的已知英文错误，不动页面其它英文。 */
  function zhError(s) {
    if (!s) return s;
    var m = /^serial port (\/dev\/[^:]+):\s*(.*)$/.exec(s.replace(/^\s+|\s+$/g, ''));
    if (!m) return s;
    var reason = m[2]
      .replace(/^Unable to acquire exclusive lock on serial port\.?$/i, '无法获取串口独占锁（可能被 robotd 占用）')
      .replace(/^Permission denied\.?$/i, '权限不足')
      .replace(/^No such file or directory\.?$/i, '设备不存在')
      .replace(/^Device or resource busy\.?$/i, '设备被占用')
      .replace(/^No such device\.?$/i, '设备不存在');
    return '串口 ' + m[1] + '：' + reason;
  }

  function fixZhErrors(root) {
    if (!root) return;
    var els = [];
    if (root.nodeType === 1 && root.matches) {
      if (root.matches('#message, .msg')) els.push(root);
    }
    if (root.querySelectorAll) {
      var found = root.querySelectorAll('#message, .msg');
      for (var i = 0; i < found.length; i++) els.push(found[i]);
    }
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      var text = el.textContent || '';
      var fixed = zhError(text);
      if (fixed !== text) el.textContent = fixed;
    }
  }

  function startZhFix() {
    fixZhErrors(document.body);
    var nodes = document.querySelectorAll('#message, .msg');
    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        var mo = new MutationObserver(function () { fixZhErrors(el); });
        mo.observe(el, { childList: true, subtree: true, characterData: true });
      })(nodes[i]);
    }
  }

  var ATTRS = ['placeholder', 'title', 'aria-label'];
  try {
    window.__duckTr = tr;
    window.__duckDict = DICT;
    /* 给 9 一键中位校准等外挂脚本用：知道当前语言，并只翻成当前语言 */
    window.__duckLang = lang;
    window.__duckT = function (s) { return lang === 'en' ? tr(s) : s; };
    window.__duckZhError = zhError;
    window.duckI18n = { lang: lang, tr: tr, t: window.__duckT };
  } catch (e) {}   /* 调试/自测用 */

  /* 原生 confirm 的文案是 webd 写死的中文；英文模式先翻再弹。
     浏览器自己的“确定/取消”按钮语言改不了，只能改内容。 */
  try {
    var nativeConfirm = window.confirm;
    window.confirm = function (msg) {
      if (lang === 'en' && msg) return nativeConfirm.call(window, tr(msg));
      return nativeConfirm.call(window, msg);
    };
  } catch (e) {}

  function walkText(root) {
    if (!root) return;
    var w = document.createTreeWalker(root, 4 /* SHOW_TEXT */, null);
    var n;
    while ((n = w.nextNode())) {
      var v = n.nodeValue;
      if (!v || !/[\u4e00-\u9fff]/.test(v)) continue;
      var t = tr(v);
      if (t !== v) n.nodeValue = t;      /* 只在真的变了才写，避免 observer 自激 */
    }
  }

  function walkAttrs(root) {
    if (!root || root.nodeType !== 1) return;
    var els = root.querySelectorAll ? root.querySelectorAll('*') : [];
    for (var i = -1; i < els.length; i++) {
      var el = i < 0 ? root : els[i];
      for (var j = 0; j < ATTRS.length; j++) {
        var a = ATTRS[j], v = el.getAttribute && el.getAttribute(a);
        if (v && /[\u4e00-\u9fff]/.test(v)) {
          var t = tr(v);
          if (t !== v) el.setAttribute(a, t);
        }
      }
    }
  }

  function applyBlocks() {
    var els = document.querySelectorAll('p.hint, p.warn, p.msg, .msg, .hint');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.getAttribute('data-i18n') === '1') continue;
      var txt = el.textContent || '';
      for (var b = 0; b < BLOCKS.length; b++) {
        if (txt.indexOf(BLOCKS[b][0]) >= 0) {
          el.innerHTML = BLOCKS[b][1];
          el.setAttribute('data-i18n', '1');
          break;
        }
      }
    }
  }

  function applyAll() {
    applyBlocks();
    walkText(document.body);
    walkAttrs(document.body);
  }

  function addButton() {
    var nav = document.querySelector('header nav') || document.querySelector('nav');
    if (!nav) return;
    if (document.getElementById('duck-lang-btn')) return;

    /* 克隆一个现有导航项，class/样式/间距和「控制」「标定」完全一致 */
    var tpl = nav.querySelector('a');
    var b;
    if (tpl) {
      b = tpl.cloneNode(false);
      b.removeAttribute('aria-current');
      b.removeAttribute('href');
      b.setAttribute('role', 'button');
      b.setAttribute('tabindex', '0');
    } else {
      b = document.createElement('button');
      b.type = 'button';
      b.style.cssText = 'margin-left:12px;padding:4px 12px;border:1px solid #2b6cb0;' +
        'border-radius:8px;background:#2b6cb0;color:#fff;font:inherit;cursor:pointer';
    }
    b.id = 'duck-lang-btn';
    b.textContent = lang === 'en' ? '中文' : 'EN';
    b.title = lang === 'en' ? '切换到中文 / Switch to Chinese' : 'Switch to English / 切换到英文';
    b.style.cursor = 'pointer';
    b.onclick = function () {
      try { localStorage.setItem(KEY, lang === 'en' ? 'zh' : 'en'); } catch (e) {}
      location.reload();
    };
    b.onkeydown = function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); b.onclick(); }
    };
    nav.appendChild(b);
  }

  function start() {
    addButton();                       /* 每个页面都加（iframe 内不重复：由 cam.html 自己判断） */
    if (lang !== 'en') {
      startZhFix();                    /* 中文模式下补翻 webd 返回的英文错误 */
      return;
    }
    document.documentElement.setAttribute('lang', 'en');
    applyAll();
    /* 有些页面（舵机/日志）在 load 之后才渲染内容，补两次 */
    setTimeout(applyAll, 300);
    setTimeout(applyAll, 1500);

    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'characterData') {
          var v = m.target.nodeValue;
          if (!v || !/[\u4e00-\u9fff]/.test(v)) continue;
          var t = tr(v);
          if (t !== v) m.target.nodeValue = t;
        } else {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType === 3) {
              var nv = n.nodeValue;
              if (nv && /[\u4e00-\u9fff]/.test(nv)) {
                var tt = tr(nv);
                if (tt !== nv) n.nodeValue = tt;
              }
            } else if (n.nodeType === 1) {
              walkText(n); walkAttrs(n);
            }
          }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
  /* cam.html（iframe）里不显示按钮，只翻译 */
  if (window.top !== window.self) {
    var btn = document.getElementById('duck-lang-btn');
    if (btn) btn.remove();
  }
})();
