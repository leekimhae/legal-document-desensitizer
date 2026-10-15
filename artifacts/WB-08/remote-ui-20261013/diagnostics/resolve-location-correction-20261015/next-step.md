# T验收电脑：更正新版分组回执取证位置

前次指导仅给旧版04_审计与恢复/resolve/receipt.commit.json，漏查新版V2存储分支，现撤回该定位指导。找不到旧文件不证明分组回执不存在，也不能用创建/复制一个同名文件补齐。

在当前WB08-正文修复正例6c0b6283-3d31-4ec1-addc-cdc81b1176fc的根目录，打开04_审计与恢复，再打开state-v2。如果里面有resolve，请把resolve整个文件夹压缩成ZIP发回，保留objects和successors及其中全部原文件。

另附当前案件根目录的storage-format.v2.json。该文件提供epoch/genesis信息，结合successors链确认当前container；不要按修改时间选最新文件，也不要只挑某个UUID文件夹里的container.json。原先要的02_解析中间产物ZIP仍保留。

新版实际回执形态为：

    04_审计与恢复\state-v2\resolve\objects\<generationId>\container.json

这只是源码确认的新版存储形态，目标目录还待实收。若state-v2、resolve或storage-format.v2.json任一项找不到，请截图该案根目录和04_审计与恢复目录，不新增或修改文件。

不用关闭工作台，不重试图片建议，不重新解析/建案，不发送mapping、密码或密钥。当前仅更正取证指引，产品修复继续暂停；source/refusal/raw绑定及整体/正式/分发/生产/WB09状态不提升。
