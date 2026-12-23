---
name: ielts-writing-grader
description: Grades IELTS Academic Writing responses (Task 1 chart/process/map reports and Task 2 essays) against the official IELTS Writing band descriptors (Updated May 2023) — Task Achievement/Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy. Use when asked to score, estimate a band, critique, or give feedback on an IELTS essay (triggers include 雅思小作文批改, 雅思大作文评分, 雅思写作估分, 评分我的雅思作文, IELTS writing feedback), or when grading an exercise file under 雅思写作/.
---

# 雅思写作评分（IELTS Writing Grader）

## 概述

依据官方《IELTS Writing Band Descriptors》（Updated May 2023），对雅思写作 Task 1 / Task 2 回答给出四项分项档位、总分、逐段错误诊断、保留原意的参考改写与提分优先级。评分标准原文与工具已随本 skill 打包在 `references/` 与 `scripts/`。

## 工作流程

### 1. 定位材料

- 先读用户作文文件。本仓库中作文位置：
  - 小作文翻译练习：`雅思写作/翻译练习/练习XX_*.md`（中文原句在前，学习者英文译文在后）
  - 大作文翻译练习：`雅思写作/大作文翻译练习/练习XX_*.md`
  - 独立作答：`雅思写作/C15-Test1-写作与口语-我的回答.md` 等（或用户直接粘贴的文本）
- 找对应原题与配图：练习标题含 `C15-Test1` / `C18-Test3` 时，对应 `雅思写作/C15-Test1-写作与口语.md` 与 `雅思写作/assets/c15-test1-task1.png`（小写 kebab-case，`task1`；大作文无图）。
- 只评价、不覆盖用户原文；只有用户明确要求时，才把批改内容追加/写入文件。

### 2. 统计词数

运行（从工作区根目录）：

```bash
python 雅思写作/ielts-writing-grader/scripts/count_words.py "<作文文件路径>" --min 150   # Task 1
python 雅思写作/ielts-writing-grader/scripts/count_words.py "<作文文件路径>" --min 250   # Task 2
```

- 脚本会跳过含中文字符的原句，只把连续英文行按段合并计数；若文件含多篇或混排导致识别异常，改用 `--text "<纯英文作文>"`。
- 报告总词数与每段词数；总词数低于 150（Task 1）/250（Task 2）必须在 TA/TR 中明确写出缺口；英文正文 ≤20 词的作答按官方规则直接 Band 1。
- 只统计英文正文，不统计中文、标题与段落标签。

### 3. 核对事实与任务完成度

**Task 1（图表/流程/地图）**

- 用 Read 读原题文件，用 ViewImage 看配图，逐项读出真实数值/步骤/位置变化，先在草稿里列一张"真实数据表"。读柱状图等精度要求高时，可用 Python/PIL 裁剪放大或按像素反推数值辅助核对。
- 逐句比对作文：数字、单位、对象、时间、比较关系是否准确；有无漏掉的关键特征；有无图上不存在的信息（原因、观点、个人经历、推断）。
- 对照 `雅思写作/方法论/小作文方法论.md` 检查用户目标项：4 段、独立 Overview、首段四步法、无结尾段、时态、比较结构（与官方标准分开列出，方法论不覆盖官方评分）。

**Task 2（议论文）**

- 拆出题目的全部问项（如"原因 + 积极/消极"）与话题限定词；逐项检查是否回应、立场是否清晰并贯穿、主要观点是否有展开与支撑、例子是否相关。
- 检查字数是否 ≥250、有无抄题/背诵套句、有无重复凑字。

### 4. 按官方描述符逐项评分

- 按任务类型读对应参考文件（需要精确表述时再读）：
  - `references/band-descriptors-task1.md` — TA / CC / LR / GRA（Task 1）
  - `references/band-descriptors-task2.md` — TR / CC / LR / GRA（Task 2）
  - `references/key-assessment-criteria.md` — 四维度官方评估要点
- 规则：
  - 每项必须**完全满足**某档全部正面特征才给该档；出现某档的负面特征即限制在该档或以下。
  - 每项给整数档（0–9），写出判分依据：对应档位的官方描述关键词 + 1–3 条来自作文的证据（引原文，附 `文件路径:行号`，行号以工作区为根）。
  - 区分 TA（Task 1）与 TR（Task 2）；不混用、不编造官方描述，引用时以 `references/` 为准。
  - Task 1 无 Overview 或 Overview 跑偏：TA 通常封顶 Band 5；明显低于 150 词会压制 TA。Task 2 缺问项或立场不清：TR 通常 ≤5。
- 计算总分：四项等权平均，按官方就近原则化为 0.5 档（如 5.25 → 5.5，5.75 → 6.0）。可补充说明：Task 1 占写作总分 1/3、Task 2 占 2/3；用户只要单篇时给该任务分即可。
- 若用户明示成绩目标（如 6.5），指出四项中哪一项差距最大、需先补哪项。

### 5. 输出批改报告（中文）

沿用已获用户认可的格式，默认输出在对话里：

1. **结论先行**：预估总分 + 分项分表格（维度 / 预估 band / 关键判分依据）。
2. **标准出处**：注明依据 `references/` 中的官方文件（Band Descriptors, Updated May 2023；Key Assessment Criteria）。
3. **逐段诊断**：引用原句并标 `路径:行号`；按 TA（Task 2 为 TR）/ CC / LR / GRA 归因；每条给改法（原句 → 修正句），同时点出优点。
4. **参考改写**：保留作者原思路与结构；Task 1 控制 150–180 词，Task 2 ≥250 词；标注词数。
5. **提分优先级**：3–6 条按影响力排序，写成下次可执行的检查动作。
6. **收尾**：可主动提出是否要把批改追加到作文文件；未获明确要求时不改动用户文件。

### 6. 一致性提醒

- 不因字数多、书写努力或表面篇幅抬分；每项证据必须来自原文（及图表核对结果）。
- 标点只按"考场环境中真实可复现的错误"计入 GRA 的 punctuation：如缺逗号/句号导致的串句、逗号粘连、句子首字母未大写、标点误用（问号/引号等）。**半角/全角标点、中英文标点混用、标点后缺空格属于笔记录入/排版现象**，手写或用英文输入法考试的考场上不会出现，**不作为扣分依据、不计入任何维度档位**；批改时最多顺带提示一句录入格式问题即可。即使计入的标点错误，也只按官方描述符的严重程度影响档位，不单独放大。
- 若 `references/` 中 PDF 的 "Updated" 日期早于 ielts.org 最新版，提醒用户更新 `雅思写作/评分标准/` 与本 skill 的 `references/`。

## 资源

| 路径（相对本 skill 目录） | 内容 |
|---|---|
| `references/band-descriptors-task1.md` | Task 1 四维度 Band 9–0 官方描述（Updated May 2023）+ 判分锚点 |
| `references/band-descriptors-task2.md` | Task 2 四维度 Band 9–0 官方描述 + 判分锚点 |
| `references/key-assessment-criteria.md` | 四维度官方评估要点（TA/TR/CC/LR/GRA） |
| `references/IELTS-Writing-Band-Descriptors.pdf` | 官方原件（9 页，Updated May 2023） |
| `references/IELTS-Writing-Key-Assessment-Criteria.pdf` | 官方原件（4 页） |
| `scripts/count_words.py` | 英文正文词数统计（跳过中文原句，按段报告，`--min` 检查下限） |
