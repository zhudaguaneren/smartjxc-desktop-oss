# SmartJXC 单机版

SmartJXC 是面向小型企业的离线进销存桌面应用。可以从报价、采购和销售单据跟踪送货、库存和收付款，也可以盘点、对账、打印和备份。Electron 提供桌面窗口，业务服务监听本机回环地址，SQLite 保存业务数据，首次启动时设置管理员。

## 编译源码

在仓库根目录使用 Node.js 24.x 和 npm 安装锁文件中的依赖。

```sh
npm ci
npm run build
```

编译成功后，前端和后端各自在自己的 `dist` 目录生成产物。要运行完整桌面应用，还需要为 Electron 构建 SQLite 原生模块。

## 在 Apple Silicon Mac 构建桌面应用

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

## Windows x64 打包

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

## 许可证

SmartJXC 自有源码、品牌图标、登录仓库插画和关于页背景以 GNU 通用公共许可证第 3 版发布，标识为 `GPL-3.0-only`。许可证全文见 [LICENSE](LICENSE)。应用内也可以离线阅读。第三方代码和组件保留各自的版权声明和许可，相关说明见 [第三方许可](THIRD-PARTY.md)。
