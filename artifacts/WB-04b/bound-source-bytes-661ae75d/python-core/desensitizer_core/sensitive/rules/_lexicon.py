"""Word lists for legal-entity recognition (T05.3).

The six structured categories of T05.1/T05.2 are *closed-form*: a number either
satisfies the form or it does not, and the form is the whole evidence.  The six
entities T05.3 adds are **open-set** names: there is no algorithm that decides
"the run `张三` is a person's name" from the string alone, and no complete list
of Chinese surnames, companies, courts or addresses exists.  A rule engine can
only do one thing honestly here, which is to write down **what it treats as
evidence** and let the lawyer check that list.  That is what this module is.

Four kinds of evidence, matching `_evidence.py`:

``lexicon``
    the run matches a listed form - a surname, an organisation's legal-form
    suffix, a court's level or specialty word, an official case-type code, an
    address unit word.  Not being in a list is only conclusive when the list is
    closed, which is why the open ones are handled as a *gate* decided with the
    label instead (see ``context.py``).
``structure``
    the run has the layers the category requires - a surname plus a name, a
    trade name plus a legal form, a year plus court code plus case type plus
    number plus `号`, an administrative division plus a street plus a house
    number.  Structure is definitional: a run without it is not a name of that
    kind, so the module drops it rather than reporting a doubtful candidate.

``NAME_NON_NAME_CHARS``
    characters that cannot carry a name.  Immediately after a surname they mean
    the run is not a name at all (`向法院`, a preposition plus a common noun, is
    not the surname `向`); further right they end the name, so a name followed by
    prose is reported at its own length.  It contains `某`, which is a special
    case worth naming: `张某某` has *already* been anonymised by whoever wrote the
    document, so redacting it again protects nothing and edits the text - that
    would be a false positive, not a miss.

The set is deliberately small and made of characters that are *not* plausible
given-name characters.  A character that is both a common function word and a
plausible name character (`为`, `在`, `有`, `和`, `明`) is excluded, because
excluding it costs at most one extra redacted character, while including it
would truncate a real name and leave a character in the clear.  The residue -
a name whose given-name character is itself a legal term (`向法`) is dropped, and
a name followed by an unlisted function character is redacted one character too
long - is stated in the acceptance notes rather than hidden.
"""
import sys
sys.dont_write_bytecode = True

# --------------------------------------------------------------------------
# 姓名
# --------------------------------------------------------------------------
# 单姓。百家姓的单字姓加上常见的新姓与少数民族姓；这是一份**定义性**词表：
# 首字不在表内的连续汉字串，本规则不认为它开启了一个姓名（见模块文档）。
SURNAMES = frozenset(
    '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭历戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍郤璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公区肖覃冼邝麦招佘禤帅门苑靖隋')
# 复姓。先于单姓尝试，否则「欧阳」会被读成单姓「欧」加名用字「阳」。
COMPOUND_SURNAMES = frozenset(
    '欧阳 太史 端木 上官 司马 东方 独孤 南宫 万俟 闻人 夏侯 诸葛 尉迟 公羊 赫连 澹台 皇甫 宗政 濮阳 公冶 太叔 申屠 公孙 慕容 仲孙 钟离 长孙 宇文 司徒 鲜于 司空 闾丘 子车 亓官 司寇 巫马 公西 颛孙 壤驷 公良 漆雕 乐正 宰父 谷梁 拓跋 夹谷 轩辕 令狐 段干 百里 呼延 东郭 南门 羊舌 微生 公户 公玉 公仪 梁丘 公仲 公上 公门 公山 公坚 左丘 公伯 西门 公祖 第五 公乘 贯丘 公皙 南荣 东里 东宫 仲长 子书 子桑 即墨 达奚 褚师'.split())
# 姓氏之后紧跟这些字，就不是姓名：法律与机关用语、单位通名、常见虚词与动词，
# 以及「某」——写字的人已经用「张某某」把姓名匿名了，再脱敏一次既不增加保护又
# 改动原文，属误报（幂等性）。
#
# 刻意**不含**「和」「为」「在」「有」「明」等既常作虚词、又是常见名用字的字：把
# 它们当边界会把真实姓名截断，留下一个字在明文里——那是漏检，比多脱一个字严重。
# 代价是多脱一个字（「陈曦与」会连「与」一起替换），本任务选择这个方向。
NAME_NON_NAME_CHARS = frozenset('法院罪刑案款项号条证据件位局厅处科室部委办署监队站组所'
                                '系等的向于称供述辩诉请求当是无未已将该其男女某住现籍曾兼'
                                '押拘捕徒缓免予驳撤销冻结划拨封扣单本每各上下'
                                '犯持驾回遭至涉获盗抢骗毒赌由与及就')
NAME_MIN_CHARS = 2
NAME_GIVEN_MAX = 2

# --------------------------------------------------------------------------
# 企业与社会组织
# --------------------------------------------------------------------------
# 组织形式后缀。有后缀才叫组织名称，因此它是**定义性**字段；后缀之前的字号
# 必须至少两个汉字，且不得整段是「某」（书写者已匿名）。
ORG_SUFFIXES = (
    '特殊普通合伙企业', '中外合资经营企业', '中外合作经营企业', '外商独资企业',
    '股份有限公司', '有限责任公司', '有限合伙企业', '普通合伙企业', '个人独资企业',
    '农村信用合作社', '律师事务所', '会计师事务所', '税务师事务所', '专利代理机构',
    '社区卫生服务中心', '疾病预防控制中心', '医学检验实验室', '仲裁委员会', '公证处',
    '高级中学', '初级中学', '职业学院', '技术学院', '实验学校', '培训中心',
    '有限公司', '无限公司', '两合公司', '股份公司', '集团公司', '合伙企业',
    '研究院', '研究所', '设计院', '科学院', '工程院', '工会', '红十字会',
    '大学', '学院', '中学', '小学', '学校', '幼儿园', '人民医院', '医院', '卫生院',
    '出版社', '报社', '杂志社', '电视台', '广播电台', '通讯社',
    '基金会', '社会团体', '协会', '商会', '联合会', '促进会', '学会', '研究会',
    '银行', '分行', '支行', '信用社', '合作社', '分公司', '子公司', '办事处', '代表处',
    '营业部', '中心', '集团', '公司', '企业',
    '工厂', '商店', '商行', '酒店', '宾馆', '饭店', '超市', '商场', '市场',
    '门市部', '经营部', '服务部', '工作室', '厂',
)
# 名称类实体（企业、法院）向左扩展时的边界字：命中即说明左边已经是另一句话，
# 而不是名称的一部分。没有它，「被告人张三系深圳市腾讯计算机系统有限公司员工」
# 会把「系张三被告人」一并读进名称里，「由广东省深圳市南山区人民法院审理」会把
# 「由」读进去，「A 与最高人民法院」会把整个并列句读成法院名称。
#
# 刻意不含「和」「涉」：「和平」「协和」「涉外」都出现在真实名称里，把它们当边界
# 会让名称少取一段（漏检方向），而「与」「由」「及」几乎只作虚词。
CLAUSE_BOUNDARY_CHARS = frozenset('系等的向于称供述辩诉请求当是无未已将该其男女某住籍曾兼'
                                  '本每各下由与及就')

# 边界字的**词内例外**。「系」「无」「未」「当」等字既是常见的法律虚词，又是常见名称用字
# 的词首——单靠字符集必然把词切成两半，而后果不是"少脱一个字"而是**整条名称消失**：
# `深圳市腾讯计算机系统有限公司` 在「系」处停走，字号只剩「统」一个字，不足
# ORG_TRADE_NAME_MIN 而被整条丢弃。这属于漏检，比多取一段严重，所以给出例外表。
#
# 判据是「边界字＋下一个字」正好等于表内的词：命中说明该字是词的一部分，而不是从句的
# 起点。反过来，`王五系深圳市…` 里那个「系」后面是「深」，不成词，照常截断。表是开放的，
# 只收录「既常见于名称、又确实含有边界字」的词；它和 `SURNAMES`、`ORG_SUFFIXES` 一样是
# 可被律师逐条审查的证据，而不是隐藏的启发式。
BOUNDARY_WORD_EXCEPTIONS = frozenset(('系统', '无线', '无限', '未来', '当代', '天下', '求是'))
ORG_TRADE_NAME_MIN = 2
ORG_NAME_MAX = 30

# --------------------------------------------------------------------------
# 法院
# --------------------------------------------------------------------------
COURT_SUFFIXES = ('铁路运输法院', '知识产权法院', '互联网法院', '海事法院', '金融法院',
                  '军事法院', '人民法院', '人民法庭', '巡回法庭', '法院', '法庭')
# 法院名称必须有层级或专门化限定语，否则「人民法院」这类通称不是某个具体法院。
COURT_QUALIFIERS = ('最高', '高级', '中级', '基层', '铁路运输', '知识产权', '海事', '金融',
                    '互联网', '军事', '林区', '农垦', '油田', '矿区')
COURT_DIVISIONS = '省市区县旗盟州镇乡'
COURT_NAME_MAX = 30

# --------------------------------------------------------------------------
# 案号
# --------------------------------------------------------------------------
# 案件类型代字，取自《最高人民法院关于人民法院案件案号的若干规定》的附件。
# 代字是**封闭**表：不在表内的类型代字不构成案号，因此候选被丢弃而不是降级。
# 已知限制：各地法院的补充代字未收录，属漏检；法院代字（省级简称＋院别代码）
# 的全国总表同样未入库，因此本任务**不校验法院代字真伪**，只校验它的形态。
CASE_TYPE_CODES = frozenset((
    # 刑事
    '刑初', '刑终', '刑再', '刑申', '刑监', '刑更', '刑罚', '刑辖', '刑他',
    # 民事
    '民初', '民终', '民再', '民申', '民监', '民特', '民保', '民督', '民催',
    '民辖', '民辖终', '民撤', '民他', '民破', '民专', '民商',
    # 行政
    '行初', '行终', '行再', '行申', '行监', '行赔', '行辖', '行他',
    # 国家赔偿
    '赔',
    # 执行
    '执', '执异', '执复', '执监', '执保', '执恢', '执转', '执他', '执辖',
    # 破产
    '破', '破申', '破他',
    # 财产保全
    '财保',
    # 司法协助与引渡
    '协', '协外',
))
CASE_YEAR_RANGE = (1949, 2099)
CASE_COURT_CODE_CHARS = 4
CASE_NUMBER_MAX_DIGITS = 7

# --------------------------------------------------------------------------
# 地址
# --------------------------------------------------------------------------
ADDRESS_PROVINCE = ('自治区', '特别行政区', '省')
ADDRESS_CITY = ('自治州', '地区', '市', '盟')
# `(?<!社)区`：`社区` 是村组级通名，不是县区级。没有这个否定后顾，
# `粤海街道科技园社区` 会被读成「街道＋一个以「区」结尾的县名」，村组层被吃掉，
# 整条地址因为只剩一级行政区划而被丢弃——一次真实的漏检。
ADDRESS_COUNTY = ('自治县', '自治旗', '区', '县', '旗')
ADDRESS_TOWN = ('民族乡', '街道', '苏木', '镇', '乡')
ADDRESS_ROAD = ('大道', '大街', '胡同', '路', '街', '巷', '弄')
ADDRESS_VILLAGE = ('社区', '嘎查', '村', '组', '屯')
ADDRESS_UNIT = ('单元', '室', '号', '栋', '幢', '座', '楼', '层', '铺')
ADDRESS_COUNTY_NO_COMMUNITY = '(?<!社)区'
# 这些字左边不再是地址：属地描述词、虚词、动词与文书用语。**刻意不含「上」「下」
# 「本」「每」「各」「达」「临」**——「上海市」「下城区」「达州」「临沂」都以它们
# 开头，放进来会让整条地址匹配不到（前缀至少两个字），那是漏检而不是精确率。
ADDRESS_BOUNDARY_CHARS = frozenset('住地所于在系其的为向来自籍贯现曾兼男女某年月日元等人'
                                   '称诉请当是无未已将该此涉及由与案址送至沿距附邻')
ADDRESS_PREFIX_MAX = 10
ADDRESS_TRIM_PREFIXES = ('中华人民共和国', '中国')
# 接受门槛：两级以上行政区划，或道路加门牌／村组。单级（「深圳市」「长安镇」）
# 与「省＋市」两级以外的粗粒度写法不接受，避免与管辖、履行地等表述混淆。
ADDRESS_MIN_LEVELS = 2
