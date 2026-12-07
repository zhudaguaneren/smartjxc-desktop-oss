# 第三方许可

SmartJXC 对自有内容采用 GPL-3.0-only。第三方组件保留各自的版权及许可声明。源码锁定的具体版本、下载来源和完整性摘要见根目录的 [npm 锁文件](package-lock.json) 和 [Windows 构建工具锁文件](tools/windows-builder/package-lock.json)。

- 静态文件响应逻辑含源自 Express 的代码，原始 MIT 声明随 [实现文件](server/src/services/ownedFileSender.ts) 保留。
- npm 锁文件中部分旧包省略了 license 字段。busboy 和 streamsearch 的发行包附有 MIT 许可，buffers 0.1.1 的维护记录标注 MIT/X11。[buffers 许可记录](https://github.com/bitpay/node-buffers/commit/1b745ee35d33eb166e15ef1866073a07c6d7de87)
- Electron、其所附的 Chromium、SQLite 驱动及其他依赖均按各自许可提供。分发二进制包时须保留适用的许可文件及声明，并依 GPL 提供对应源码。Windows 打包脚本另外为原生组件生成第三方声明并校验随包的许可文件。
