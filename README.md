# #2410 报价单编辑页（S3-SALES-031 · Member Space Platform · Quotation Edit Page）

预做交付包：报价单编辑页 `/sales/quotes/new?lead_id=` 与 `/sales/quotes/:id/edit`，左侧报价输入、右侧后端试算结果、四级审批层级徽章、只读态与审批链弹窗。技术栈 Vite + React 18 + TypeScript + TDesign + Vitest + Testing Library + MSW。

**全部数据为自拟虚构数据**（星野设计工作室、远山咨询、A-101/C-301 等空间单元、苏珊/何桐/聂川等人均为虚构），不出现真实客户名。**金额一律以分存整数**，折扣以 bp 存整数，配置从环境变量读取（见 `.env.example`），不引入会把数据发到境外服务器的第三方 SDK。

---

## 验收标准逐条对照表

| # | 验收标准（工单原文，逐字） | 实现 | 测试 | 截图/证据 |
|---|---|---|---|---|
| 1 | All values in the results section come from the preview API response; no amount calculation is performed on the frontend (component test asserts that rendered values equal mock response values) | 右侧结果区每个数值都渲染 `preview` 响应字段，页面只调用 `formatCents` 做分→千位分隔货币串的**展示格式化**，无任何求和/折扣/押金计算；行标题也用响应的 `product_label` | `QuoteEditPage.test.tsx`「验收1」2 条用例：逐项断言 `pv-row-0-standard/-discount/-final`、`pv-rent-free/-total/-first-year/-deposit/-concession/-rule-version` 的文本**等于** mock 响应值的格式化结果（如 `1280000` 分 → `¥12,800.00`、`575bp` → `5.75%（575bp）`）；第二条改响应后渲染随之变化 | docs/screenshots/quote-tier-consultant-green.png（0 折扣：标准月租 ¥12,800.00 = 1280000 分）、quote-edit-draft.png（500bp 折扣：规则折扣 -¥640.00 = 64000 分） |
| 2 | During continuous input, only 1 preview request is sent within the 400ms debounce window (component test) | `QuoteEditPage.tsx` 的 useEffect 里 `setTimeout(firePreview, 400)`，表单每次变更重置计时器；请求序号防竞态 | 「验收2」3 条用例：拦截 preview 计数——初始 1 次；同窗口内连续改 3 次备注只再发 1 次（等待到 2 后再等 300ms 仍为 2）；折扣 `5.25` 进请求体是 `discount_bp: 525`；三位小数 `5.256` 显示校验错误且不发请求 | — |
| 3 | The submit button is disabled when the maximum permission is exceeded (screenshot + component test) | `preview` 响应 `approval_tier === 'exceeds_max'` 时提交按钮 `disabled`；徽章灰色 `超出最大权限` + 路由说明 | 「验收3」3 条用例：exceeds_max 时按钮禁用 + 徽章/路由文案；consultant 对照可点；supervisor 徽章文案 | docs/screenshots/quote-tier-exceeds-grey.png（截图前脚本先断言按钮处于禁用态，否则报错退出） |
| 4 | In read-only mode, all input controls are disabled and a "Revise" button is displayed (screenshot) | 报价单状态 `pending_approval / approved / sent`（`isReadOnlyStatus`）时：橙色横幅「页面只读」、全部输入控件 `disabled`、保存/提交按钮不渲染、显示「修订」按钮（点击调 mock 修订接口生成新草稿并跳转） | 「验收4」2 条用例：q-2002（pending_approval）横幅文案 + 7 个控件逐个断言禁用 + 修订按钮；q-2001（draft）可编辑、折扣回填 `5.00` | docs/screenshots/quote-readonly-pending.png（横幅 + 全灰输入 + 修订按钮） |

## 工单「本单范围」逐项对照

| 范围项 | 实现位置 | 证据 |
|---|---|---|
| 路由 `/sales/quotes/new?lead_id=` | `src/App.tsx`（Route path="/sales/quotes/new"） | 截图 quote-tier-*.png 页头「新建报价单」+ 线索条 |
| 路由 `/sales/quotes/:id/edit` | `src/App.tsx`（Route path="/sales/quotes/:id/edit"） | 截图 quote-edit-draft.png（q-2001）、quote-readonly-pending.png（q-2002） |
| 产品行：产品类型 + 数量 | `QuoteEditPage.tsx` 行编辑器（mode=type），类型下拉 + 数量 InputNumber | 截图 quote-readonly-pending.png（按产品类型 开放工位 × 4） |
| 产品行：从房态选择空间单元，仅 vacant / reserved_by_me 可选 | 行编辑器（mode=unit）；单元下拉按 `canSelectUnit`（src/lib/quote.ts）禁用 occupied / reserved_by_other；数量固定 1 | MSW 数据 `src/mocks/data.ts` ROOM_UNITS 覆盖 4 种房态；quote.test.ts 4 条 canSelectUnit 用例；测试断言默认行取第一个可选单元 A-101 |
| 租期月数 / 付款周期 / 租期起始日 | 输入区三个控件（InputNumber / Select / DatePicker），只读态禁用 | 截图输入区；readonly 截图中全部置灰 |
| 附加折扣请求：百分比最多 2 位小数，提交换算 bp | `percentToBp`（src/lib/quote.ts）+ 输入校验（非法显示 `quote-discount-error` 且不发 preview） | 测试：5.25→525bp 进请求体；5.256 拦截；quote.test.ts 6 条 percentToBp 用例 |
| 附加免租天数 / 备注 | 输入区两个控件 | 截图 quote-edit-draft.png（30 天、备注「首次入驻优惠（虚构备注）」） |
| 输入变化 400ms 防抖调 `POST /api/sales/quotes/preview` | `QuoteEditPage.tsx` debounce effect | 验收2 测试 |
| 结果区九项：每行标准月租/规则折扣/最终月租 + 免租天数/合同总额/首年金额/押金/让利率/规则版本号 | 全部渲染 preview 响应字段（`PreviewResponse`） | 验收1 测试逐项断言；截图右侧面板可见全部 9 项 |
| 前端不做金额计算，只格式化分值 | 仅用 `formatCents`（千位分隔，不做算术） | quote.test.ts formatCents 5 条用例；验收1 测试 |
| 四级徽章：consultant 绿 / supervisor 橙 / director 红 / exceeds 灰 + 提交禁用 | `TIER_THEME` 映射（Tag theme success/warning/danger/default），层级判定在后端响应 | 4 张截图 quote-tier-*.png（md5 互不相同）；验收3 测试 |
| 每个徽章显示路由说明文字 | `routing_description` 字段渲染在徽章下方 | 测试断言文案；4 张截图中均可见 |
| 低于底价额外 alert | `below_floor_price` 为 true 时渲染红色 Alert（含底价金额） | docs/screenshots/quote-floor-alert.png；测试断言「低于底价」+ `¥10,240.00` |
| Save Draft 按钮 | `POST /api/sales/quotes/save`，成功显示「草稿已保存」 | docs/screenshots/quote-save-success.png；测试 |
| Submit for Approval：提交前弹窗显示审批链 | Dialog 展示响应的 `approval_chain`（逐级角色/姓名/动作），确认后调 `POST /api/sales/quotes/:id/submit` | docs/screenshots/quote-approval-chain-modal.png（3 级链：苏珊→何桐→聂川，均虚构）；测试 |
| pending_approval / approved / sent 只读 + Revise 按钮 | `isReadOnlyStatus` + 横幅 + 全控件禁用 + 修订按钮 | 验收4 测试 + quote-readonly-pending.png |
| 接口未就绪用 mock | MSW：rooms / preview / quote 详情 / save / submit / revise 共 6 个端点（src/mocks/handlers.ts） | 全部测试经 MSW node 跑通 |

## 运行与复跑（陌生人照此一条条跑应得到相同结果）

环境：Windows 11、Node v20.18.0、npm 10.8.2。无外部服务依赖（接口全部为 MSW mock）。截图需要本机装有 Chrome 或 Edge（脚本自动探测，playwright-core 不另下载浏览器）。

```bash
npm ci --registry=https://registry.npmmirror.com
npm test          # 10 个文件 71 条用例
npm run build     # tsc && vite build
npm run shots     # 9 张截图到 docs/screenshots/（需先 build）
```

### npm test 真实输出（最终代码状态）

```
 ✓ src/lib/money.test.ts (3 tests) 4ms
 ✓ src/lib/treeUtils.test.ts (11 tests) 7ms
 ✓ src/mocks/scenario.test.ts (2 tests) 4ms
 ✓ src/lib/quote.test.ts (21 tests) 19ms
 ✓ src/components/PageState.test.tsx (3 tests) 448ms
 ✓ src/pages/MemberFormPage.test.tsx (4 tests) 945ms
 ✓ src/pages/TagTreePage.test.tsx (6 tests) 1252ms
 ✓ src/App.test.tsx (2 tests) 693ms
 ✓ src/pages/MemberListPage.test.tsx (6 tests) 1922ms
 ✓ src/pages/QuoteEditPage.test.tsx (13 tests) 11105ms

 Test Files  10 passed (10)
      Tests  71 passed (71)
   Start at 04:21:21
   Duration 44.66s
```

每文件用例数：money 3、treeUtils 11、scenario 2、quote 21、PageState 3、MemberForm 4、TagTree 6、App 2、MemberList 6、QuoteEditPage 13，合计 71。其中 QuoteEditPage.test.tsx 的 13 条 = 验收1×2 + 验收2×3 + 验收3×3 + 验收4×2 + 范围项×3。

### npm run build 真实输出

```
dist/index.html                 0.41 kB │ gzip:   0.36 kB
dist/assets/index-Bg_GHJk0.css  266.38 kB │ gzip:  28.60 kB
dist/assets/index-BslvgmN5.js   1,156.74 kB │ gzip: 358.37 kB
✓ built in 52.71s
```

（有 chunk > 500kB 警告：TDesign + React 主包未做代码分割，不影响运行；真实接入时可按路由分割。）

### npm run shots 真实输出（md5 去重断言内置，重复即报错退出）

```
[shots] md5 quote-tier-consultant-green.png = c06fac8d58ca2e744825aac428dbe976
[shots] md5 quote-tier-supervisor-orange.png = 2f36cde3e9ee11afee1e15569fcc00d2
[shots] md5 quote-tier-director-red.png = d226a018761e950247c2ec2057114874
[shots] md5 quote-tier-exceeds-grey.png = 0ba556578c61150be5a189b5d4344758
[shots] md5 quote-floor-alert.png = 21558e0702281e72f96504c6035e7819
[shots] md5 quote-save-success.png = b08efa4d30547f2c6cd6581b12bcd9d0
[shots] md5 quote-approval-chain-modal.png = 0feb3d4bcefefc7cecfed2ccede46309
[shots] md5 quote-readonly-pending.png = cfd0500f6fcf17c4f192afd288822ce6
[shots] md5 quote-edit-draft.png = 9168ce790f43fd1d7ebe77dddbb54ce7
[shots] 完成，共 9 张，输出目录：docs/screenshots
```

每张截图前脚本都先用 `waitForFunction` 等到证明该状态的文字出现（如「需主管审批」「低于底价」「草稿已保存」「页面只读」），exceeds 态还先断言提交按钮确实禁用，等不到即报错退出。9 张 md5 互不相同（默认态与 consultant 态是同一渲染，去重拦截后不再单拍）。

## 与后端真实接口的集成点（当前全部为 MSW mock）

| Mock 端点 | 方法 | 真实接入时替换 |
|---|---|---|
| `/api/sales/rooms?lead_id=` | GET | 房态接口（就绪后去掉 mock） |
| `/api/sales/quotes/preview` | POST | 后端试算接口；请求体含 `discount_bp`（bp 整数），响应即结果区全部字段 + 审批层级 + 审批链 + 底价标记 |
| `/api/sales/quotes/:id` | GET | 报价单详情（编辑态回填） |
| `/api/sales/quotes/save` | POST | 保存草稿 |
| `/api/sales/quotes/:id/submit` | POST | 提交审批 |
| `/api/sales/quotes/:id/revise` | POST | 只读态「修订」生成新草稿 |

- 替换方式：`src/main.tsx` 的 `enableMocking()` 在真实环境不调用即可（`VITE_API_BASE_URL` 指向后端）。接口信封 `{ code: 0, data }`，非 0 抛错（`src/api/client.ts`）。
- mock 专用覆盖参数（仅测试/截图用，真实后端不依赖）：页面 URL `?tier=consultant|supervisor|director|exceeds_max` 与 `?floor=1`，由 `handlers.ts` 的 `resolvePreviewOverrides` 读取，用于稳定复现四种徽章与底价告警；层级本身的真实判定在后端（mock 里按让利率 bp 分档 ≤500/≤1500/≤3000/其余）。
- mock 的试算公式只是演示确定性（规则折扣 = 标准月租 × bp/10000、押金 = 3 个月、让利率 = 折扣 + 免租折算 bp），真实计算以后端为准——前端不依赖这些公式。

## 配置（环境变量）

见 `.env.example`：`VITE_API_BASE_URL`（默认 `/api`）、`VITE_MOCK_SLOW_DELAY_MS`（mock 慢响应演示，默认 3000）。代码中无任何硬编码密钥、绝对路径或真实客户信息。

## 已知边界与说明

- 只读态（pending_approval/approved/sent）不发起 preview 请求，右侧结果区为空——只读页面不允许重新试算，工单只要求输入禁用 + Revise 按钮（验收4）。
- 默认让利率为 0 时结果区显示 0.00%（0bp）、规则折扣 ¥0.00，属 mock 正常返回。
- TDesign `Select`/`InputNumber`/`DatePicker` 不透传 `data-testid`，页面包了一层带 testid 的容器元素再取内部 input 断言（`QuoteEditPage.test.tsx` 的 expectInputDisabled）。
- `?tier=` / `?floor=` 是 mock 专用参数；不带参数时层级由 mock 按让利率分档计算（默认 0 折扣 → consultant）。
- 模板示例页（/admin/demo、会员列表、标签树、会员表单）保留作为三态/列表/树/表单的参考实现，其 24 条用例继续通过。
