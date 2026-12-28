# 你一生的故事

把照片、对话和足迹放回发生的那一天。翻到一张旧照片，也可以看看几年前的同一天，自己正在哪里，和谁说过话。

这是基于 [Timelinize](https://github.com/timelinize/timelinize) 的独立中文分支，英文名 **Story of Your Life**。项目名取意于特德·姜的同名小说。首版保留原有导入、搜索和存储能力，重新设计了打开资料库、首次导入和按日回看的流程。

![同一顿晚餐也是旅行中与一个人的故事](docs/unrolled.png)

[开场逐帧预览（60 fps）](docs/entry.mp4) · [三股墨迹成环、整环展开与字体试读（约 30 秒）](docs/stories.mp4) · [墨环细节](docs/ink-folds.png) · [整书](docs/stories.png) · [手机展卷](docs/phone-line.png) · [字体试读](docs/proof.png)

[观看触墨与翻日实录（MP4）](docs/ink.mp4) · [首次设置](docs/setup.png) · [手机宽度预览](docs/mobile.png) · [触墨成字](docs/reading.png) · [交互分镜](docs/interaction.md) · [产品决策与验证计划](docs/product.md) · [上游 README](UPSTREAM.md)

## 从整书翻到一天

1. 轻触墨迹，等书名浮现后打开资料库。也可以直接跳过序章。选择一个空文件夹建库，填一个名字，语义搜索默认关闭。
2. 从本地导入几张带拍摄时间的照片或一份日历导出文件。任务完成后点「回到扉页」。
3. **触碰墨环，展开一条故事。** 圆周按主题、人物和记录类型分区。移动指针看下方题名，点按后整圈从下方打开，拉长成一条两端渐隐的时间线。也可以点右下角的故事数量来选。沿墨线拖动或用方向键翻阅，点「合环」返回。
4. **把同一条记录放进不同的故事。** 标题、文件名、关键词和短正文里的中英文词汇用于识别美食与旅行，人物来自已有资料库关联。不会分析照片画面。点详情的「归入故事」可手动添加主题和人名。标记按资料库存于此浏览器，清除网站数据会丢失。
5. **试读字体。** 点右上角「字体」，默认使用宋体与 Allura，中文和英文可以分开选。书名、题名和按日浮现的短句随选择变化。隶书字库以繁体为主，部分简体字由宋体补齐。[字体来源与许可](frontend/resources/fonts/ink/NOTICE.md)
6. **按日阅读。** 左下角「按日」保留每日墨字、触墨成字和旋转翻日。每日预览取前 96 条，完整记录可从时间线查阅。「只读类型」在本次会话中隐藏内容。

**为什么时间线里只有几张图？** 时间线默认只看最近有记录的一天。点「全库图片」查看所有日期的图片，或点「无日期图片」查看没有时间戳的记录。导入时没有提取到日期的图片会留在相册，应用不会把导入时间当作拍摄时间。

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
node --test tests/*.test.cjs
```

前端测试只使用 Node.js 内置模块。截图来自本地临时资料库，人物及日程均为虚构。界面按浏览器本地日期展示当天记录，保留偏移量不同的原始时间供核对。

## 来源和许可

本分支于 2026-12-23 基于 [Timelinize 11ecc5a](https://github.com/timelinize/timelinize/commit/11ecc5af75a5b0e0250c6197eb213e2b2b7f7c7d) 修改，主要变化为中文品牌、独立配置、首次使用流程、日历导航和时间显示。原项目作者与版权信息见源码和[上游说明](UPSTREAM.md)。本项目沿用 [GNU AGPL](LICENSE)，第三方依赖遵循各自的许可。
