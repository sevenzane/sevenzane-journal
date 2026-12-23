import { pair } from "../lib/i18n";
export const site = {
  name: "Sevenzane Journal",
  description: pair(
    "A personal journal of technology, research, ideas, and interactive learning.",
    "一本关于技术、研究、思想与交互式学习的个人期刊。",
  ),
  focus: pair(
    "I write to understand how AI systems work, from the mathematics of a single update to the decisions behind a reliable application. This journal collects technical essays, research notes, and experiments you can run in the browser.",
    "我写作，是为了理解 AI 系统如何运作——从单次参数更新的数学，到构建可靠应用背后的取舍。这本期刊收录技术随笔、研究笔记，以及可在浏览器中直接运行的实验。",
  ),
  areas: [
    pair("AI agents and tool reliability", "AI 智能体与工具可靠性"),
    pair("Machine learning and neural optimization", "机器学习与神经网络优化"),
    pair("Language models and inference systems", "语言模型与推理系统"),
    pair("Computer science and software design", "计算机科学与软件设计"),
  ],
  projects: [
    {
      title: pair("Interactive gradient descent", "交互式梯度下降"),
      url: "/articles/gradient-descent/#experiment",
    },
  ],
  links: [
    { title: pair("RSS feed", "RSS 订阅"), url: "/rss.xml" },
    { title: pair("Article archive", "文章归档"), url: "/archive/" },
  ],
};
