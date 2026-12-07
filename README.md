# SmartJXC 单机版 · 给小店和批发商用的离线进销存

客户订了 20 箱货，今天先送 12 箱，余下 8 箱下周送，月底再一起结账。在 SmartJXC 新建销售单时开启“分批送货”，填上 20 箱，再分别开 12 箱和 8 箱的送货单。每次确认送达后，库存按实际送达数量扣减。收到货款再登记，月底可以按客户核对往来余额。

适合由一名管理员在一台电脑上管理进货、销售、库存和往来账款的小店或小型企业。业务数据保存在本机 SQLite，断网也能办理业务。Windows 和 Apple 芯片 Mac 都有包含运行环境的桌面程序。

[下载 Windows 安装版][win-setup] · [下载 Windows 便携版][win-portable] · [下载 Mac 版][mac-arm] · [查看版本说明和校验文件][release]

## 看一笔分批送货怎么记

![SmartJXC 实际操作，从创建分批销售单到核对客户应收](media/split-delivery-preview.webp)

[下载 38 秒高清演示（MP4）](https://github.com/zhudaguaneren/smartjxc-desktop-oss/releases/download/v2.0.1/SmartJXC-2.0.1-demo.mp4)

演示在空账本中录制，商品、客户和金额均为虚构。复印纸起初有 40 箱，客户订 20 箱，每箱 120 元。

| 操作 | 剩余库存 | 该客户应收余额 |
| --- | ---: | ---: |
| [首批 12 箱确认送达](media/first-delivery.png)，余下 8 箱待送 | [28 箱](media/stock-ledger.png) | 0 元（这笔分批销售尚未全部送达） |
| 末批 8 箱确认送达，订单完成 | 20 箱 | 2,400 元 |
| 登记收款 1,000 元后查看[客户对账单](media/customer-statement.png) | 20 箱 | 1,400 元 |

<details>
<summary>查看商品列表和低库存预警</summary>


![商品管理界面，列出商品成本、销售价、当前库存和预警库存](media/product-list.png)

图中使用演示数据。索引标签贴剩余 8 包，低于设定的 25 包预警库存，列表会直接标红，方便决定下一次补货。

</details>

## 下载桌面程序

当前版本为 **2.0.1**。Windows 日常使用可选安装版，需要免安装启动时可选便携版。

| 平台 | 下载 | 使用方式 |
| --- | --- | --- |
| Windows 10/11 x64 | [下载安装版 EXE][win-setup] | 双击运行安装向导，可为当前用户选择安装目录。 |
| Windows 10/11 x64 | [下载便携版 EXE][win-portable] | 双击即可运行。业务数据仍保存在当前 Windows 用户的数据目录。 |
| macOS · Apple 芯片（M 系列） | [下载应用 ZIP][mac-arm] | 解压后将 **SmartJXC 单机版.app** 拖入“应用程序”。 |

Windows 两个版本均未签名，已完成交叉构建和解包核验，真机安装与升级仍待验证。Mac 版使用本地签名，未经 Apple 公证，已实际验证首次设密、商品写入和重启读回。源码、文件校验值和版本说明见 [v2.0.1 发布页][release]。

安装或使用中遇到问题，可以[反馈问题][issues]。请附上系统版本和 SmartJXC 版本，方便复现。

## 能办理哪些业务

| 业务 | 可以做什么 |
| --- | --- |
| 商品和往来单位 | 建立商品分类、商品、客户和供应商档案，开单时直接选取。 |
| 采购和入库 | 保存采购草稿，到货后确认入库，让采购数量进入库存。 |
| 报价和销售 | 给客户开报价单，客户确认后可转为普通销售草稿，沿用商品明细。需要分批送货时，直接新建销售单并开启“分批送货”。 |
| 送货和出库 | 普通销售按单确认出库。分批送货可以逐批开送货单，按每批确认送达的数量扣减库存。 |
| 库存管理 | 查库存流水和预警，盘点实物数量，通过库存调整处理差异。 |
| 收付款和对账 | 按客户或供应商查看应收、应付及预收预付，登记实际收付款，核对往来余额。 |
| 报表和打印 | 查看销售、采购和库存情况，打印业务单据。工作台可查看销售额、当月采购及库存预警。 |

## 第一次使用

1. 首次打开程序，按提示设置本机管理员密码。设置成功后点“返回登录”，输入刚设置的密码。
2. 在全新试用库中，可以用虚构资料走一遍采购。在“主数据”中新建商品分类和商品“演示复印纸”，单位选“包”。新建供应商“演示文具商行”，选中该分类并保存，再在供应商列表的“商品绑定”勾选这件商品。开单前先确认库存为 0。
3. 建一张采购单，选择这个供应商和商品，数量填 10 包。确认入库后，到“库存管理”查看该商品，现有库存应为 10 包，库存流水应有一笔增加 10 包的记录。

如果想继续试销售收款、备份和重启后的数据，可以跟着[Windows 首次试用卡](guides/first-trial.md)走完一笔虚构交易。

## 数据保存在哪里

| 系统 | 默认数据目录 |
| --- | --- |
| Windows | `%APPDATA%\SmartJXC` |
| macOS | `~/Library/Application Support/SmartJXC` |

在“备份与恢复”可导出完整备份，也可以单独备份基础资料或业务数据。业务库文件名为 `business.sqlite`。Windows 安装版和便携版在同一系统用户下共用这份数据。换电脑时，可从原电脑导出完整备份，再到新电脑的“备份与恢复”页面导入、校验并恢复。恢复前先备份目标电脑已有的数据，按页面提示输入管理员密码确认。

[win-setup]: https://github.com/zhudaguaneren/smartjxc-desktop-oss/releases/download/v2.0.1/SmartJXC-2.0.1-x64-setup.exe
[win-portable]: https://github.com/zhudaguaneren/smartjxc-desktop-oss/releases/download/v2.0.1/SmartJXC-2.0.1-x64-portable.exe
[mac-arm]: https://github.com/zhudaguaneren/smartjxc-desktop-oss/releases/download/v2.0.1/SmartJXC-2.0.1-mac-arm64.zip
[issues]: https://github.com/zhudaguaneren/smartjxc-desktop-oss/issues/new
[release]: https://github.com/zhudaguaneren/smartjxc-desktop-oss/releases/tag/v2.0.1

## 使用反馈

正在[公开征集首次安装和实际业务反馈](https://github.com/zhudaguaneren/smartjxc-desktop-oss/issues/1)。如果你做过批发、送货或对账，也欢迎说明哪一步最费时间。

遇到问题时，可以[提交 Issue][issues]，写明操作系统、SmartJXC 版本、操作步骤，以及预期和实际看到的结果。举例时请使用虚构的商品、客户和金额。

如果这款软件适合你的小店，可以点页面右上角的 **Star** 收藏，方便以后找到下载地址。

## 从源码构建

<details>
<summary>查看工具链、编译和桌面打包命令</summary>

### 编译前后端

在仓库根目录使用 Node.js 24.x 和 npm 安装锁文件中的依赖。

```sh
npm ci
npm run build
```

编译成功后，前端和后端各自在自己的 `dist` 目录生成产物。要运行完整桌面应用，还需要为 Electron 构建 SQLite 原生模块。

### 在 Apple Silicon Mac 构建桌面应用

原生构建需要一个已提交且没有待提交修改的 Git 工作区。从 ZIP 获取源码时，请先在解压后的源码目录初始化 Git 并提交源码。原生构建脚本校验工具链和输入文件。当前规格为 Node.js 24.18.0、npm 11.16.0、Python 3.14.2、Apple Clang 21.0.0 和 macOS SDK 27.2。以下命令在仓库根目录的同一个终端执行，输出写入本次新建的目录。确认 `python3` 指向上述 Python 版本。

```sh
INPUT="$(mktemp -d)"
INPUT="$(cd "$INPUT" && pwd -P)"
curl -fL https://sqlite.org/2026/sqlite-autoconf-3540100.tar.gz -o "$INPUT/sqlite-autoconf-3540100.tar.gz"
curl -fL https://nodejs.org/download/release/v24.18.0/node-v24.18.0-headers.tar.gz -o "$INPUT/headers.tar.gz"
tar -xzf "$INPUT/headers.tar.gz" -C "$INPUT"

node scripts/standalone-sqlite-native-build.mjs \
  --root "$(pwd -P)" --commit "$(git rev-parse HEAD)" \
  --sqlite-archive "$INPUT/sqlite-autoconf-3540100.tar.gz" \
  --headers-directory "$INPUT/node-v24.18.0/include/node" \
  --python "$(python3 -c 'import os,sys;print(os.path.realpath(sys.executable))')" \
  --output "$(pwd -P)/.tmp/native-builds/local" \
  --install-dependencies > "$INPUT/native.json"
```

构建器返回驱动目录和清单摘要。启动器和打包器用这次构建的摘要核对清单和驱动文件。重复构建时请选一个新的原生输出目录名。

```sh
export SMARTJXC_SQLITE_NATIVE_ARTIFACT="$(node -p 'require(process.argv[1]).output' "$INPUT/native.json")"
export SMARTJXC_SQLITE_NATIVE_MANIFEST_SHA256="$(node -p 'require(process.argv[1]).manifestSha256' "$INPUT/native.json")"
npm run build:desktop:mac -- "$INPUT/mac" "$SMARTJXC_SQLITE_NATIVE_ARTIFACT"
open "$INPUT/mac/SmartJXC 单机版.app"
```

打包时会复用本机已安装的对应版本 Electron。首次缺少桌面运行文件时会调用 Electron 自带的安装程序下载。本地 macOS 构建使用 ad-hoc 签名。桌面启动后按界面提示创建本地业务库，并妥善保管自己生成的业务备份。

### Windows x64 打包

仓库提供 Apple Silicon Mac 到 Windows x64 的交叉构建脚本，目标为安装版和便携版。沿用上面的 SQLite 压缩包、Node 头文件和 `INPUT` 目录，另外下载 LLVM-MinGW 和 Electron 导入库。脚本会校验输入摘要。安装、升级和数据恢复需在目标 Windows 机器上验证。

```sh
npm ci --prefix tools/windows-builder
curl -fL https://github.com/mstorsjo/llvm-mingw/releases/download/20261104/llvm-mingw-20261104-ucrt-macos-universal.tar.xz -o "$INPUT/llvm-mingw.tar.xz"
curl -fL https://artifacts.electronjs.org/headers/dist/v45.2.1/win-x64/node.lib -o "$INPUT/node.lib"
npm run build:desktop:windows:native -- \
  --root "$(pwd -P)" --commit "$(git rev-parse HEAD)" \
  --llvm-archive "$INPUT/llvm-mingw.tar.xz" \
  --sqlite-archive "$INPUT/sqlite-autoconf-3540100.tar.gz" \
  --node-import-library "$INPUT/node.lib" \
  --headers-directory "$INPUT/node-v24.18.0/include/node" \
  --output "$INPUT/windows-native"
npm run build:desktop:windows -- --native-artifact "$INPUT/windows-native" --output "$INPUT/windows"
```

</details>

## 许可证

SmartJXC 自有源码、品牌图标、登录仓库插画和关于页背景以 GNU 通用公共许可证第 3 版发布，标识为 `GPL-3.0-only`。许可证全文见 [LICENSE](LICENSE)。应用内也可以离线阅读。第三方代码和组件保留各自的版权声明和许可，相关说明见 [第三方许可](THIRD-PARTY.md)。
