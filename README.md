# 职业收入曲线实验室

一个零依赖的交互式前端页面，用三条累计税前收入曲线比较不同职业选择：继续留在原公司、主动跳槽，以及被裁并获得 N+1 后再入职。

## 快速打开

| 用途 | 链接 |
| --- | --- |
| 在线试用（推荐） | [https://mangoceral.github.io/career-income-curve-lab/](https://mangoceral.github.io/career-income-curve-lab/) |
| GitHub 仓库 | [https://github.com/MangoCERAL/career-income-curve-lab](https://github.com/MangoCERAL/career-income-curve-lab) |
| 直接打开页面文件 | [https://github.com/MangoCERAL/career-income-curve-lab/blob/main/index.html](https://github.com/MangoCERAL/career-income-curve-lab/blob/main/index.html) |

> 不想克隆代码时，点「在线试用」即可在浏览器里直接玩。

## 功能

- 配置原公司工作年限，支持按 0.5 年调整
- 配置原月薪、新月薪、被裁后空窗期与观察周期
- 对比三条累计收入曲线，并可独立隐藏或恢复任意路径
- 展示路径间实时收入差额、曲线交点和关键结果
- 结果金额使用 `w` 缩写，输入金额仍按元填写
- 适配桌面端和移动端

## 本地运行

需要 Node.js 18 或更高版本。

```powershell
npm start
```

然后打开 [http://127.0.0.1:4173](http://127.0.0.1:4173)。

## 测试

```powershell
npm test
```

## 计算口径

- 所有结果均为累计税前收入，不考虑个税、社保、公积金、奖金、调薪、投资收益或通货膨胀。
- “继续留任”按原月薪持续累计。
- “主动跳槽”默认立即入职，按新月薪持续累计。
- “被裁后再入职”在第 0 个月先计入简化的 N+1 补偿，即 `(原公司工作年限 + 1) × 原月薪`；空窗期工资为 0，之后按新月薪累计。
- 实际经济补偿受当地法律、工资基数上限、工作年限折算及劳动合同等因素影响。本项目仅用于情景比较，不构成法律、财务或职业建议。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
