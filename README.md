# 你一生的故事

把照片、对话和足迹放回发生的那一天。翻到一张旧照片，也可以看看几年前的同一天，自己正在哪里，和谁说过话。

这是基于 [Timelinize](https://github.com/timelinize/timelinize) 的独立中文分支，英文名 **Story of Your Life**。项目名取意于特德·姜的同名小说。首版保留原有导入、搜索和存储能力，重新设计了打开资料库、首次导入和按日回看的流程。

![扉页，展开内容预览后的虚构日程](docs/story.png)

[首次设置](docs/setup.png) · [手机宽度预览](docs/mobile.png) · [产品决策与验证计划](docs/product.md) · [上游 README](UPSTREAM.md)

## 先试读一天

1. 选一个空文件夹创建资料库，填一个名字。语义搜索可选，默认关闭。
2. 从本地导入几张带有拍摄时间的照片，或一份带起止时间的日历导出文件。扫描后确认来源和设置，再开始导入。
3. 任务完成后点击「回到扉页」。先看最近的一天，也可以选日期、翻到最早或跳过空白日。
4. 点「显示内容预览」查看片段。点「往年这一天」查找前五个年份里同月同日的记录。原始资料可从每条记录进入，图表仍在「统计」。

> 本项目处于预览阶段。请保留原始数据和备份，首次体验建议用少量副本。分支使用独立配置目录，手动打开已有资料库仍可能触发上游的数据变更。请勿将无认证的本地管理接口暴露到公网。部分高级选项、导入器和提示仍为英文。

## 从源码运行

需要 Go（本版使用 1.25.8 验证）、C 编译器、pkg-config、libvips 开发库，以及处理视频所需的 FFmpeg。可参考[上游编译说明](https://github.com/timelinize/timelinize/wiki/Develop)。上游发布包没有本分支的中文扉页。

```sh
git clone https://github.com/noir-hedgehog/story-of-your-life.git
cd story-of-your-life
CGO_ENABLED=1 go build -o story-of-your-life .
./story-of-your-life serve
```

浏览器打开 [本地应用](http://127.0.0.1:12002/)。与上游使用相同的默认端口，请避免同时运行。macOS 配置保存在 `~/Library/Application Support/Story of Your Life/`。Go 模块路径和资料库内部标识保持兼容。修改前端后需重新编译，开发时也可以使用配置项 `website_dir` 指向本仓库的 `frontend` 目录。

## 验证

```sh
go test ./...
node --test tests/story.test.cjs
```

日期测试只使用 Node.js 内置模块。截图来自本地临时资料库，人物及日程均为虚构。界面按浏览器本地日期展示当天记录，保留偏移量不同的原始时间供核对。

## 来源和许可

本分支于 2026-12-23 基于 [Timelinize 11ecc5a](https://github.com/timelinize/timelinize/commit/11ecc5af75a5b0e0250c6197eb213e2b2b7f7c7d) 修改，主要变化为中文品牌、独立配置、首次使用流程、日历导航和时间显示。原项目作者与版权信息见源码和[上游说明](UPSTREAM.md)。本项目沿用 [GNU AGPL](LICENSE)，第三方依赖遵循各自的许可。
