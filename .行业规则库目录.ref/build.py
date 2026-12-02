# -*- coding: utf-8 -*-
"""行业规则库目录.xlsx —— 两个 sheet：
  ① 规则库总目录（外包项目运营诊断智能体知识库 11 类规则）
  ② 专家vs大模型边界（通用大模型对比 AI 行业专家）
数据来源：知识库清单（kb_stats 统计）+ 种子 v2.3.1 最新口径（措施卡 100 / 知识包 60 / 写作要求 5713 字），全量脱敏。
"""
try:
    import openpyxl
except ImportError:
    import subprocess, sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "openpyxl>=3.1.0"])
    import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side


def xl_color(css_hex: str) -> str:
    value = css_hex.removeprefix("#").upper()
    if len(value) != 6:
        raise ValueError(f"Expected #RRGGBB, got: {css_hex}")
    return "FF" + value


XL_HEADER_BG = xl_color("#4472C4")   # 表头深蓝
XL_HEADER_FG = xl_color("#FFFFFF")   # 表头白字
XL_LIGHT = xl_color("#D9E2F3")       # 浅底
XL_ACCENT = xl_color("#2F5597")      # 强调蓝
XL_BORDER = xl_color("#BFBFBF")      # 边框灰

thin = Side(style="thin", color=XL_BORDER)
BORDER_ALL = Border(left=thin, right=thin, top=thin, bottom=thin)
F_HEADER = Font(name="微软雅黑", size=10.5, bold=True, color=XL_HEADER_FG)
F_BODY = Font(name="微软雅黑", size=10)
F_TITLE = Font(name="微软雅黑", size=13, bold=True, color=XL_ACCENT)
AL_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
AL_LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)

OUT = r"D:/AI工具包/2026-10-16-17-30-15/行业规则库目录.xlsx"

wb = openpyxl.Workbook()
wb.properties.title = "行业规则库目录"


def build_sheet(ws, title, headers, rows, widths, left_cols):
    """通用建表：第1行标题、第2行表头、第3行起数据（锚点：标题1/表头2/数据3~2+len）"""
    last_col = chr(ord("A") + len(headers) - 1)
    # 标题区（合并居中）
    ws.merge_cells(f"A1:{last_col}1")
    c = ws["A1"]
    c.value = title
    c.font = F_TITLE
    c.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 26
    # 表头（第2行）
    for i, h in enumerate(headers):
        cell = ws.cell(row=2, column=i + 1, value=h)
        cell.font = F_HEADER
        cell.fill = PatternFill("solid", fgColor=XL_HEADER_BG)
        cell.alignment = AL_CENTER
        cell.border = BORDER_ALL
    ws.row_dimensions[2].height = 20
    # 数据区（第3行起）
    for r, row in enumerate(rows):
        excel_row = 3 + r
        for i, v in enumerate(row):
            cell = ws.cell(row=excel_row, column=i + 1, value=v)
            cell.font = F_BODY
            cell.alignment = AL_LEFT if i in left_cols else AL_CENTER
            cell.border = BORDER_ALL
            if r % 2 == 1:
                cell.fill = PatternFill("solid", fgColor=XL_LIGHT)
    # 列宽
    for col, w in widths.items():
        ws.column_dimensions[col].width = w
    # 冻结表头 + 筛选
    ws.freeze_panes = "A3"
    ws.auto_filter.ref = f"A2:{last_col}{2 + len(rows)}"


# ============ Sheet1 规则库总目录 ============
ws1 = wb.active
ws1.title = "规则库总目录"
h1 = ["序号", "规则大类", "编号体系", "数量", "管什么", "在智能体里怎么用", "备注"]
rows1 = [
    (1, "四维审查维度", "A/B/C/D/E + 子项号（A1…E3）", "5 方面 / 29 子项", "看什么：判定每句话命中哪个审查维度",
     "四大维度＝极致的现场管理(A7) / 无敌的外包铁军(B9) / 卓越的招聘交付(C6) / 领先的 IT 系统(D4)，另设加分项(E3)；每子项含审查要点、证据信号、整改标签、措施族、关键词", "维度名采用集团标准名，不得简写"),
    (2, "输入覆盖度判定", "FULL / MEC / DESC / MISS / NA", "5 状态", "信息够不够：只判输入完整性，不影响评分",
     "未提及、有描述无机制 → 必须补；有机制无记录 → 建议补；已覆盖 → 通过；确认不涉及 → 计「无/不相关」", "配套追问话术模板"),
    (3, "判定标准A", "D1–D5 / RF-01~09 / M-STD…", "五维 5 + 红灯 9 + 方法族 20", "好坏怎么判：事项打分、红灯一票否决、触发措施",
     "五维各 0–3 分（覆盖率/符合性/有效性/持续性/闭环性）；命中红灯直接提 P0；结论阈值：亮点≥12 分且无红灯、不足≤8 分或命中红灯、之间为待确认", "置信度<0.60 一律降级「待确认」"),
    (4, "评分规则", "SC-P1-01…SC-P4-02", "4 Part / 17 评分项", "打多少分：100 分制 + K 折算",
     "总得分 = (Part.1+Part.2+Part.3 实得) × K + Part.4 加分；K = 1 + 不适用项满分合计 / 100", "Part.1 关键指标 50 / Part.2 现场查验 30 / Part.3 满意度 20 / Part.4 加分"),
    (5, "优先级矩阵", "P0–P3", "矩阵 3×3 + 交期 4 档", "先做哪个：紧急度 × 重要度定整改顺位",
     "交期：P0=7 天 / P1=14 天 / P2=30 天 / P3=90 天", "重要度用星级（★★★★☆），安全合规类直接 5 星"),
    (6, "措施卡库", "ACT-族-序号（ACT-SOP-01…）", "100 张 / 12 族", "怎么改：痛点 → 建议行动项",
     "12 族：SOP / QC / IE / HR / GOV / RSK / SCH / CHG / FLX / CAR / AUT / TPM；每卡含步骤、关键点、验收口径、不适用情形", "知识库无对口卡时标「措施待补充」，可由 AI 增强补建议并标注出处"),
    (7, "知识包库", "KP 条目", "60 条 / 14 域", "经验兜底：问题场景 → 根因 → 措施组合",
     "覆盖新能源制造、医疗健康、仓储物流、快消制造、石化化工、通信制造等行业场景", "与四维审查体系并行，作关键词兜底匹配"),
    (8, "整改标签", "TAG-S/Q/M/H/C/D/V/DT", "8 分类", "怎么归类：报告维度分类",
     "S-安全 / Q-质量 / M-管理 / H-人员 / C-成本 / D-交付效率 / V-看板目视化 / DT-数字化", "严格使用，不可自定义"),
    (9, "信息提取信号词", "按需求/痛点/亮点三组", "需求 12 + 痛点 74 + 亮点 31 词", "从口述与补充文本里提取需求、痛点、亮点",
     "负面词（缺失/投诉/未建立…）进痛点分拣，正面词（达标/表彰/闭环…）进亮点与加分项", "提取结果按「同一件事只说一次」去重后进报告"),
    (10, "写作要求", "04 卷 §一~§十三", "13 章 + 附（5713 字）", "怎么成文：走访记录表、速览与详细报告的写作规范",
     "含模板格式保护、三段式总结、访问目的/效果、星级口径；§十三定「同一件事只说一次：可放在一起说，但不要重复」", "2026-12-01 新增去重要求，程序已同步落实"),
    (11, "独立评价项", "客户满意度 / 员工满意度", "2 项", "客户、员工满意度独立评级",
     "等级口径：优 / 良 / 待改善 / 待确认；结合四维判定 + 输入文本 + Part.3 评分", "独立于四大维度，进报告模块二"),
]
build_sheet(ws1, "行业规则库目录 · 外包项目运营诊断智能体（知识库 v2.3.1）",
            h1, rows1,
            {"A": 6, "B": 16, "C": 24, "D": 20, "E": 24, "F": 52, "G": 34},
            left_cols={1, 2, 4, 5, 6})

# ============ Sheet2 专家vs大模型边界 ============
ws2 = wb.create_sheet("专家vs大模型边界")
h2 = ["序号", "对比维度", "通用大模型", "AI 行业专家（本智能体）", "一句话总结"]
rows2 = [
    (1, "判定依据", "概率生成，同一问题换个问法答案就变", "确定性规则：五维评分卡 + 9 条红灯 + 结论阈值，同输入同结果", "可复现，才叫判定"),
    (2, "可追溯性", "给出「像专家的话」，难以核对出处", "每条结论挂证据信号与规则编号（如 RF-04、D2），判定依据随 JSON 导出复核", "条条有出处"),
    (3, "打分口径", "无法保证多次打分口径一致", "100 分制公式 + K 折算，17 个评分项各档位预先写死", "分分有公式"),
    (4, "措施建议", "泛泛建议（建体系、加强管理）", "措施卡 100 张：步骤、关键点、验收口径、不适用情形齐全，带编号可落地", "给的是可验收的动作"),
    (5, "数据诚实", "可能脑补补齐，看着像真的", "置信度<0.60 一律降「待确认」；缺数据留空标注待补，宁可留白绝不编造", "不编造是底线"),
    (6, "更新方式", "依赖模型版本，知识更新不可控", "知识库 MD 可导入回写（版本日志 2.0.0 → 2.3.1 全程留痕），本地可回滚", "规则自己养、自己管"),
    (7, "数据安全", "数据需上传云端处理", "纯前端本地运行，录入数据只在本机浏览器，不上云", "敏感数据不出门"),
    (8, "覆盖盲区", "什么都敢答，错了不易察觉", "规则覆盖不到的缺口老实标「措施待补充」，可开 AI 增强补一版建议并标注「大模型 · 需人工复核」", "专家也知道自己的边界"),
    (9, "适用分工", "发散探讨、文案润色、通用问答", "现场走访后的标准化诊断：评分、判定、整改清单、跟踪闭环", "各干各的活"),
]
build_sheet(ws2, "通用大模型 vs AI 行业专家 · 边界对比（配套辅导重点②）",
            h2, rows2,
            {"A": 6, "B": 14, "C": 34, "D": 52, "E": 24},
            left_cols={1, 2, 3})

wb.save(OUT)
print("saved:", OUT)
print("sheets:", wb.sheetnames)
