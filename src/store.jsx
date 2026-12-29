import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import { DEFAULT_SENSITIVE_WORDS, generateTopics } from './utils/copyGenerator'
import { todayStr, addDays, recordQty } from './utils/helpers'
import { isHotAccount, sampleDays, accountDue } from './utils/publish'
import { recordDelete, clearDelete, setWordTime, syncAll, GIST_ID_KEY, LAST_SYNC_KEY, markLocalDirty } from './utils/sync'
import { getStoredToken } from './utils/cloudBackup'
import { dedupeCopies, dedupeProducts } from './utils/dedupe'
import { ACCOUNT_MAP, mapAccount, isLegacyAccount } from './utils/accounts'
import {
  getAccounts, getExecStatus, getAggregateCounts, recomputeTopStatus,
  normalizeSample, getLogistics, isArchivedSample, EXEC_STATUS,
} from './utils/sampleStatus'

const StoreContext = createContext(null)

// 名称归一：去空白、转小写，用于产品 ↔ 样品同名匹配
function normName(s) { return String(s || '').replace(/\s+/g, '').toLowerCase() }

// 名称去空格：去掉中文与中文/非汉字之间的分隔空格，保留英文单词之间的空格；首尾空白也去掉
function squashName(s) {
  return String(s || '')
    .replace(/\s+/g, ' ').trim()
    .replace(/([\u4e00-\u9fa5])\s+/g, '$1')
    .replace(/\s+([\u4e00-\u9fa5])/g, '$1')
}

const STORAGE_KEY = 'blogger_workbench_data_v1'
const VERSION_KEY = 'blogger_workbench_version'
const CURRENT_VERSION = '29'

// 自动放弃阈值：同一账号 + 同一产品（一条样品）发布满 N 条视频仍 0 出单 → 自动置为「放弃」并提醒
export const AUTO_ABANDON_PUBLISH_COUNT = 5

// 全球账号映射已统一由 ./utils/accounts 提供（ACCOUNT_MAP / mapAccount）


// 植研加睫毛胶水：用户整理后内置文案（thumb-up=出单，check=用过；末 # 行为指定话题
const jiemaoSeed = [
  {
    "content": "我勒个豆！\n植研加不愧是你啊\n运动暴汗一整天到晚上还没掉\n还是无甲醛 不辣眼\n到底谁还没用上啊",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  },
  {
    "content": "植研加！\n你的权威我后知后觉\n运动暴汗到刘海滴水\n睫毛还是牢牢扒在眼睛上\n还是无甲醛 不辣眼\n求别停产 我会一直用",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  },
  {
    "content": "男朋友说\"眼妆好美\"\n我就明白这睫毛胶水没白用\n假睫毛用它随便一刷\n爆哭一整天都不会掉\n无甲醛不辣眼\n求别停产 我会一直用",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  },
  {
    "content": "求别停产🥺！我会一直用\n跟crush看电影\n爆哭都没掉\n我就知道！\n植研加胶睫毛胶水我买对了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  },
  {
    "content": "闺蜜问我\"眼睛怎么闪闪的\"\n我内心猛笑 那当然啦\n不枉我用的植研加星空胶假睫毛胶水\n自带细闪是我的小心机",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  },
  {
    "content": "朋友问我是不是种睫毛了\n我就知道这款\n植研加假睫毛胶水选对了\n无甲醛还粘得牢\n新手随便涂涂都像妈生睫~",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#植研加",
      "#植研加睫毛胶水",
      "#睫毛胶水",
      "#平价彩妆",
      "#好物推荐"
    ]
  }
].map((c, i) => ({
  id: 'p_jiemao_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '植研加睫毛胶水', '植研加', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// olly女维：用户整理后内置文案（thumb-up=出单，check=用过；末 # 行为指定话题
const ollySeed = [
  {
    "content": "露思的眼光还是太超前了\n也没人告诉我女维这么🐮啊\n这才几天\ncrush以为我住小韩了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  },
  {
    "content": "没人懂吗\n人整体的光泽感\n才是最显贵的\n💇‍♀️👨‍🦲💅",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  },
  {
    "content": "你一句\"好美\"\n我就知道跟着露思买对了\n随便吃吃\n我勒个逗\n闺蜜以为我背着她偷偷飞小韩了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  },
  {
    "content": "没早睡没擦粉\n只是吃对东西了而已\n太快了🥹",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  },
  {
    "content": "你的一句\"漂亮了\"\n就知道我的坚持没有白费\n17合1成份巨顶\n美国原装进口之前挺贵\n现在活动一瓶30粒才啥价啊",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  },
  {
    "content": "你一句\"老钱风\"\n我就知道OLLY买对了\n老钱的精髓就是\n💇‍♀️💅👩‍🦲",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#olly",
      "#olly女维",
      "#女性复合维生素",
      "#olly懂你漂亮做自己",
      "#olly懂你好好养自己"
    ]
  }
].map((c, i) => ({
  id: 'p_olly_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, 'olly女维', 'OLLY', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 珀芙研冷膜：用户整理后内置文案（thumb-up=出单，check=用过；末 # 行为指定话题
const lengmoSeed = [
  {
    "content": "你一句 \"脸蛋又泛红起皮\"\n转头我开始用珀芙研冷膜\n肌肤一下子就舒缓安定下来\n皮肤匀净舒展 状态稳的一批\n现在 Crush 总忍不住凑近多看几眼",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你上妆总是卡粉不服帖\n不懂这个珀芙研冷膜有多好用！\n每晚睡前厚厚敷一层\n小脸摸起来软嫩又透亮\n素颜简单涂个口红就能从容出门",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "男友一句 \"你脸怎么总是泛红敏感\"\n我就果断入手了这珀芙研冷膜\n每天睡前坚持厚敷修护\n素颜近距离凑近看\n皮肤嫩到别人都以为偷偷打了底",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "拜见珀芙研大王\n我将永远追随你\n脸不红了也不烫了\n还一整个水灵灵的💦\n素颜出门都被夸好看",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "没人出来管管这个\n珀芙研舒缓冷膜嘛？\n睡前厚涂\n皮肤干燥泛红被治了\n素颜出门被怀疑抹了粉\n珀芙研还得是你",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "懒人熬夜党狂喜！！\n睡前厚厚涂一层\n第二天小脸又嫩又润\n谁能看出我熬了大夜\n跟朋友出门都以为我最近早睡早起",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "皮肤好的人共情不了…\n一换季小脸又干又红又敏\n自从用了珀芙研舒缓修护冷膜\n脸蛋被养的也不闹小脾气了\n朋友见了都给我要链接！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "知道 PDRN 的姐妹！\n都知道卖的多贵\n珀芙研你可倒好\n到手半斤才这个价格\n那我真的要涂全身\n来报答你‼️",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研冷膜真有你的\n一罐到手这个价格了\n我这全身涂都不心疼\nPDRN 快到皮肤里来！！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研你是疯了吧\n之前大几百买的冷膜\n现在才这个价\n能不能退我点💰啊",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "我也不想炫耀啊\n但是男朋友已经送我入春\n第一罐冷膜了\n那你呢\n不会还在用清水洗脸吧",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "不用去小韩\n也可以实现 PDRN 自由\n珀芙研的冷膜\n真有你的\n这个价格\n还能到手半斤！！！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "急急急！！\n我要为珀芙研冷膜疯狂尖叫！\n最近风大天冷脸被刮得又干又疼\n敷了两天恢复了！！\n皮肤肉眼可见的透亮\n日常维稳嘎嘎牛！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "为这款冷膜疯狂打 call！！🐷\n换季脸干起皮粗糙\n抹在脸上像冰淇淋🍦\n用完皮肤又嫩又亮\n关键价格超香！\n天天敷都不心疼！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "报一丝\n以后合照不用 p 我了\n我已经不是起皮糙妹了\n睡前厚敷 15 分钟\n脸蛋嫩的嘞\n素颜都敢原相机拍了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜换季你脸不红不敏\n不懂这个冷膜的含金量\n每晚随便敷敷\n我勒个豆！\n素颜出门都被怀疑抹了粉",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你脸不干不起皮\n不懂这珀芙研大白罐有多香！\n白天薄涂维稳 晚上厚敷急救\n脸蛋水润润的\n素颜涂个口红就能出门\n谁看了都问是不是偷偷打底了！",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "面膜真的很贵吗\n用空一罐又一罐\n99到手半斤多\n从熬夜蜡黄脸到现在这样\n里面的甜只有我自己知道",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#冷膜",
      "#面膜",
      "#护肤",
      "#好皮肤养出来"
    ]
  }
].map((c, i) => ({
  id: 'p_lengmo_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研冷膜', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 珀芙研闪光棒：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const shanguangSeed = [
  {
    "content": "被珀芙研次抛狠狠拿捏了！\n每天早晚一支\n脸蛋细腻又透亮\n素颜都被夸皮肤状态好！\n30支才这个价格\n恨不得安利给所有姐妹",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "大数据别再藏着这款精华了\n珀芙研闪光棒次抛精华\n也太好用了！\n关键到手 30 支才这个价！\n早晚随便涂涂\n素颜出门都抗打",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研聚光次抛\n小小的一支\n却藏着大大的能量！\n早晚一支，温和养护肌肤\n脸蛋慢慢变得细腻紧致\n素颜的皮肤状态真的骗不了人～",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "我严重怀疑里面加了什么黑科技\n熬夜松垮粗糙脸\n晚上随便用用\n皮肤巨细腻紧致嘭嘭弹\n素颜出门还被怀疑抹粉了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "男友一句 \"你好白\"\n我就再也没换过\n熬夜脸黄真的太显脏了！\n全靠珀芙研聚光精华次抛救我\n熬大夜也不暗沉发黄\n素颜自带透亮感\n早八素颜出门也能轻松拿捏",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "男朋友一句 \"你的脸好嫩\"\n我就知道珀芙研的闪光棒用对了\n水润质地不黏腻贼好吸收\n珀芙研的精华我真的超级爱\n现在素颜出门男朋友还以为我抹了粉\n趁着这波活动赶紧冲",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "只有用过才知道！ \n珀芙研聚光精华次抛的含金量\n 早晚一支，紧致嘭弹 \n素颜出门都被夸 \n脸好紧好嫩、年轻好几岁！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研闪光棒真的有点牛\n随便涂一涂\n就针对脸上的各种颜色真的手拿把掐\n关键到手 30 支才这个价\n趁着这波活动赶紧冲",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "只有用过才知道！ \n珀芙研聚光精华次抛的含金量\n 早晚一支，紧致嘭弹 \n皮肤状态看起来更在线\n素颜出门都更有底气",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "谁懂啊😭\n被珀芙研次抛狠狠圈粉了\n每天早晚一支\n简单又方便\n现在护肤步骤都离不开它\n难怪身边姐妹都在囤",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#次抛精华",
      "#精华液",
      "#护肤",
      "#好皮肤养出来"
    ]
  }
].map((c, i) => ({
  id: 'p_shanguang_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研闪光棒', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 维特健灵湿轻饮
const shiqinSeed = [
  {
    "content": "你有你的冰美式\n我有维特健灵湿轻饮\n报一丝姐妹\n这个秋天之后\n我们将是陌生人😂",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "放弃冰☕️\n跟随维特健灵水水丸\n终于读懂了跟风的原因\n想到秋天原相机自由\n就忍不住hhh🤣",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "建议申遗\n小小一瓶\n全是对💧♻️好的11种绿绿小草\n坚持30天素颜出门都被夸\n这到底算不算回本\n是不是要坚持一直喝?",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "不会就我刚知道吧!\n想精简内服\n直接选维特健灵湿轻饮\n30多年老港牌你看现在才啥价\n我先囤为敬",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "我试图告诉所有女生\n距离跨年2个月\n每天两瓶湿轻饮\n什么风格都手拿把掐\n姐想要姐得到！",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "十一倒计时15天\n我将偷偷卷在闺蜜前面\n这次且看朋友圈\n我一定赢",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "嫁对了人是什么感觉\n大概就是脸上的笑容越来越多\n他常说\"幸福就好了\n不是让你来受苦的\"\n睁不开，睡不醒\n冰美式的苦我也不吃了\n因为维特健灵湿轻饮\n已经喝到嘴了",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "平时懒得煲汤汤水水的姐妹\n可以试试\n香港三十多年老牌子\n不是盖的\n自营工厂+线下门店\n还真不是谁都能学的!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "不想晒背变得焦香酥脆👧🏾的姐妹\n可以试试维特健灵烘干\n香港三十多年老牌子\n不是盖的\n自营工厂+线下门店\n还真不是谁都能学的!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "卡🔢期的姐妹要烘干\n可以试试维特健灵\n🍬👉❌，就很安心\n香港三十多年老牌子\n不是盖的\n自营工厂+线下门店\n还真不是谁都能学的!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "懒得打卡泡脚的姐妹\n可以试试维特健灵烘干\n代代牛的以为⚖坏了\n香港三十多年老牌子\n不是盖的\n自营工厂+线下门店\n不是谁都能学的!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "每天一瓶\n偷偷卷一下\n努力惊艳闺蜜✨\n期待朋友圈状态在线💪",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "男人搞不定就算了\n自己你还搞不定??\n现在每天雷打不动2️⃣支湿轻饮\n比上班打卡还准时",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "有了去年的经验\n今年入秋早早把湿轻饮备上\n11种🌿成分古法熬煮\n润物细无声",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "本美女想要!\n本美女得到!\n谁让你是30年中式老牌旗下的\n👑👑小蓝饮\n11种🌿成分古法熬煮\n我就是要好好把自己\n养成自己想要的样子!!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "很久没见的朋友\n相约小长假出去玩\n看到我说\n今天的伪素颜化的真好啊\n我就知道这次我选对了\n毕竟我出远门的话赶路不化妆素颜!",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "工作后真的离不开这个湿轻饮\n每天早上一瓶\n平时懒得煲汤汤水水的姐妹可以试试\n永远把自己放在第一位",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "当我突然意识到\n和crush十一旅游\n还剩1️⃣0️⃣天...\n抓紧维特健灵一下\n比✌断🐮啊",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "开窍了\n知道买维特健灵湿轻饮了\n终于不是只会端着热水\n喊少吃🍦🍦多泡脚\n的渣选手了！",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "一个冷知识\n女生别一味泡脚了\n试试烘干\n代代嘎嘎牛\n跟⚖坏了一样",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "一个冷知识\n女生烘干\n别一味买电煮壶了\n试试维特健灵\n代代嘎嘎牛",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "一个冷知识\n女生别一味吃铁了\n没除草怎么种花\n试试维特健灵烘干\n代代嘎嘎牛",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "太筷了!!\n终于体验了一把\n衣服任我挑的乐趣",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "我好奇多少人捡漏\n这个维特健灵祛湿轻\n本来🔢卡顿下不去\n现在被蛐蛐是不是失恋了",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#祛湿轻", "#亲测分享", "#好物分享"]
  },
  {
    "content": "我现在\n对男人没有任何欲望\n眼里全是对\n穿的最🔥的渴望",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "你有你的冰美式\n我有维特健灵湿轻饮\n\"报一丝 姐妹\"\n这个夏天之后\n我们将是陌生人",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
  {
    "content": "我说累点好低\n老公立马给我买了\n维特健灵湿轻饮\n果然真正爱你的男人\n是舍得关心你的",
    "hasOrder": false, "used": false,
    "topics": ["#维特健灵", "#湿轻饮", "#亲测分享", "#好物分享"]
  },
]

// 维特健灵湿轻浴（泡脚包）
const shiqinYuSeed = [
  { "content": "可惜你不懂…\n红花+防己+干姜+艾草+豆蔻...\n18味中式小草\n简直夯爆了…\n这个十一能好好装波大的", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "花十万✈小韩\n不如坚持泡脚一个月\n这不比帕姐还顶？?\n十一原相机 我来了", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "不是泡脚就有用\n选对了\n状态手拿把掐\n18味中式材料\n好东西终于让我用上了", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "忙完一天才懂\n好好善待自己有多治愈\n不用熬煮不用搭配\n拆开直接泡\n温热感漫上来\n卸下整日疲惫\n简单的睡前仪式感🌙", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "现在对复杂养生没执念\n眼里只惦记睡前泡脚\n每天雷打不动泡一会\n比刷手机还准时\n18味中式材料泡脚包\n好东西就是要分享", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "过日子时代\n好好睡觉\n睡前泡脚\n把自己养好\n比什么都重要", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#亲测分享"] },
  { "content": "泡脚虽好\n会泡更重要\n18味中式小草\n简直夯爆了", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#养生"] },
  { "content": "至低成本的内养方式\n就是泡脚\n但是没人会告诉你\n好的泡脚材料怎么选", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#养生"] },
  { "content": "一个养生小知识\n不是泡脚就有用\n选对料才省心\n别再只用清水泡啦\n草本泡脚包\n睡前 10 分钟，轻松放空\n日常放松小习惯\n在家就能安排", "hasOrder": false, "used": false, "topics": ["#维特健灵", "#湿轻浴", "#泡脚", "#养生"] },
]

// 维特健灵祛湿轻：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const weiteSeed = [
  {
    "content": "男人没了可以再找\n但维特健灵祛湿轻这个活动\n错过真的没了！\n3瓶抵正装，性价比拉满\n港台女明星的��生信息差\n打工人直接闭眼囤！",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "谁懂啊！\n这波价格直接杀疯了\n三瓶正装到手\n感觉像捡了大便宜✨\n再也不用和回南天的沉重感死磕了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "放弃冰☕\n跟随维特健灵水水丸\n终于读懂了跟风的原因\n想到夏天👗👙自由\n就忍不住hhh😜",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "三瓶到手才这个价\n恨不得找我所有闺蜜👭\n来帮我薅\n回南天的苦，\n我是一点都不想吃🙂",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "男朋友分手了可以再找\n但是维特健灵3瓶抵正装量\n到手才这价！\n错过可真没了…\n港台女明星的信息差\n懂得都懂！",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "报一丝🤚\n下个月就 40度了\n我们👙见",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "可惜你没用过\n不然你根本不知道\n这三个字的含金量\n老祖宗严选真的有点\n东西在啊……谁懂\n这也没吃多久……",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "青天大老爷啊\n第一次用，谁能想到\n给我这么大的惊喜\n好害怕它会消失\n三瓶到手正装量这个价\n恨不得找我所有闺蜜👭\n来帮我薅...\n香港品牌 维特健灵水水丸",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "冷知识:\n潮女别再一味喝薏米水\n试试香港大品牌\n维特健灵 水水丸\n断了饭也不敢把你断了！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "沃趣港女的嘴也太严了吧！\n不要等到回南天再后悔！\n到手3瓶抵正装量\n这一波不薅我是真的睡不着！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "你们继续喝薏米水吧\n我有它就够了😎\n香港大品牌就是🐮~",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  },
  {
    "content": "你永远可以相信\n大馋丫头们的选品能力\n只要它不停产我就一直回购\n马上夏天了\n我要把之前输的都赢回来‼️",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#好物推荐",
      "#亲测分享",
      "#强烈推荐"
    ]
  }
].map((c, i) => ({
  id: 'p_weite_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '维特健灵祛湿轻', '维特健灵', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 褪黑素：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const tuimelSeed = [
  {
    "content": "坐了10小时飞机...\n看到旁边帅哥睡的好香\n问了一下才知道.....\n原来是美国进口OLLY\n一点都不带犹豫入...\n晚上来了一粒 好家伙\n熬夜党必备啊！牛啊！",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "可惜你没试过\n不然你根本不知道\n维特健灵宁心的含金量\n白天忙忙碌碌\n晚上就想给自己一点松弛感\n睡前那一刻\n真的太治愈了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "成年人的一天\n从⏰开始\n也该有个温柔的结束\n现在每天睡前\n都会记得打卡维特健灵宁心\n把照顾自己变成一种习惯",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "宁心➕早点放下手机\n慢慢找回属于自己的生活节奏\n维特健灵宁心👍\n一粒10h昏迷级\n睡个好觉真的不难",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "香港老品牌👍\n晚上强制关机 睡爽了！！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "牛的，一粒=10+⏰\n没再半夜醒了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "香港30年大品牌👍\n晚上强制关机 睡爽了！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  },
  {
    "content": "我不想有坏情绪\n我想早点睡…\n世界上有两种快乐\n开心的笑和睡个好觉\n愿你两者皆",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#维特健灵",
      "#宁心",
      "#好好休息",
      "#休息",
      "#好物分享"
    ]
  }
].map((c, i) => ({
  id: 'p_tuimel_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '褪黑素', '', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// PH地中海咖啡：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const coffeeSeed = [
  {
    "content": "这个世界什么都是假的\n只有PH咖啡的权威是真的！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "\"忍住，我把美食忍住\"\n加油，老己！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "拜见PH地中海黑咖！\n马上40度☀️\n小女子能不能穿上\n漂亮👗👙📷就靠您了🙏",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "本来以为是智商税…\n被闺蜜按头安利的PH地中海咖啡\n喝了才知道\n明星私藏的懒人好物是真的香！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "自律入✅\n代餐入✅\n爱出片入✅\n太快了🥹",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "别再一天天的纠结\n他爱不爱你\n下个月就 30 度了\n给我做💪硬气的女人\n姐先冲了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "PH 你小子真有点东西\n这速度真的绝！\n难怪大半个娱乐圈都在喝\n1 杯等于 1/8 个苹果\n便捷包装，随时随地喝",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "虽然夏日☀️的较量\n已经开始了\n但我一点也不慌张\n我有它给我兜底",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "我的老天\n这 ph 地中海咖啡\n真有点东西\n太快了\n妈妈以为我一个人\n没有好好吃🍚",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "算了\n跟你们这些 2 位数的人\n说不清楚\n我先干为敬了\n这个夏天我也要赢",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "真抱一丝啊\n下个月就 30 度了\n我得争口气\n做朋友圈坠装的女人",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "咖啡机跟着我也是倒霉\nph 地中海黑咖的权威\n我真的后知后觉！\n下个周就 35 度了\n接下来我要狠狠📷",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "你永远可以相信\n大馋丫头们的选品能力\n只要它不停产我就一直回购\n马上夏天了\n我要把之前输的都赢回来‼️",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "第一批受害者出现了\n太太太筷了\n我妈都以为我\n在外吃不上🍚",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  },
  {
    "content": "对不起了PH咖啡\n5折券我抢到了\n这个夏天我要惊艳所有人",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#PH地中海咖啡",
      "#咖啡",
      "#黑咖啡",
      "#好喝不贵"
    ]
  }
].map((c, i) => ({
  id: 'p_coffee_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, 'PH地中海咖啡', 'PH', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 珀芙研修护霜正装：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const xiuhuazhengSeed = [
  {
    "content": "脸部泛红入\n换季干痒入\n日常维稳入\n屏障受损入",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你脸不起皮不粗糙\n不懂珀芙研修护霜的威力\n早薄涂晚厚敷\n皮肤水嫩透亮\n素颜出门也超有底气！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你脸不红不敏\n不懂珀芙研 728 修护霜的含金量\n红脸灭火器🧯 温泉水修护💦\n厚敷急救 薄涂维稳\n水润软嫩好状态\n素颜出门都被夸抹了粉",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "脸干燥起皮的\n状态不稳的姐妹\n珀芙研修护霜来了\n早上 晚上坚持用\n舒缓又水润💧\n出门被误以为做了项目",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "之前犹豫没入手的\n现在这个价位真的别错过\n坚持早晚使用\n素颜状态好到常被误会化妆",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研你真的懂我们\n终于把修护霜价格降下来了\n熬夜暗沉蜡黄起皮的姐妹\n一定要去试试它",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "我也不想买啊\n可是今天它是这个价哎\n一半的💰\n能买到正装量\n错过真的就没有了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "最近天天吹空调\n脸总感觉干巴巴的\n还好有珀芙研修护霜\n洗完脸涂一层\n舒舒服服结束一天\n这才是夏天该有的仪式感🌙",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "夏天皮肤又开始闹情绪？\n对自己好点吧！\n珀芙研修护霜\n洗完脸直接涂\n软软嫩嫩超舒服\n爱自己从稳住皮肤开始！🌸✨",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "求求干敏皮焊死这个面霜\n换季别人都在爆皮\n你偷偷在水灵灵\n睡前厚涂 = 给脸泡温泉\n早上起来嫩到发光\n我敏肌的男友都忍不住偷用！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "算了 和你们小脸\n不干不敏 不爱闹小脾气的说不清楚\n就这个珀芙研舒缓保湿修护霜\n太懂敏感肌了！\n换季泛红干痒全拿捏！\n早晚随便涂涂小脸嫩嫩滴\n素颜出门都被要护肤攻略～",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "干敏皮的本命面霜找到了！\n别人换季又红又干还掉皮\n而我早上薄涂、晚上厚敷\n脸蛋子养得又软又嫩\n珀芙研给的底气真拿得出手",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研你搞什么？\n这个保湿修护霜刚收到\n就刷到官旗现在\n拍一发 5才这个价！\n恨不得 找所有闺蜜来帮我薅！！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "没人跟我说\n珀芙研送这么多小样啊!",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "不是\n珀芙研你告诉我\n同样 100g 的修护霜\n才多少钱？\n已经喊上 所有闺蜜来抢了！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "干敏肌姐妹快冲！\n这款修护霜真的太懂敏感肌了！\n换季泛红干痒全拿捏\n早晚薄涂厚敷\n脸蛋子嫩到不行\n素颜都被追着要护肤攻略~",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你小脸不红不敏\n不懂珀芙研修护霜的含金量\n每晚睡前敷一敷\n我勒个豆！\n脸蛋光滑又水嫩\n素颜出门都被误以为化了妆…",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  }
].map((c, i) => ({
  id: 'p_xiuhuazheng_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研修护霜正装', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 绵绵的羊小莓好湿巾：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const mianmianSeed = [
  {
    "content": "求大数据把这条推给热恋期的女生\n记住了❤️主动为你考虑清洁的男生\n一定比只知道买小雨伞的靠谱\n要分清\"对他好\"和\"对你好\"的区别\n爱人如养花\n爱你的人会主动照顾你为你考虑…",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#绵绵的羊#湿巾",
      "#清洁湿巾",
      "#女生必备",
      "#清洁卫生"
    ]
  },
  {
    "content": "一代人有一代人的鸡蛋要抢😂\n哈哈啊哈哈\n这个价跟白捡有什么区别！",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#绵绵的羊#湿巾",
      "#清洁湿巾",
      "#女生必备",
      "#清洁卫生"
    ]
  },
  {
    "content": "钱没了可以再赚\n但是绵绵的羊小莓好湿巾\n十几块就到手 2 盒 20 片🥰\n要是错过就真的没有了啊闺蜜们",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#绵绵的羊#湿巾",
      "#清洁湿巾",
      "#女生必备",
      "#清洁卫生"
    ]
  },
  {
    "content": "在乎女生需求的品牌真的很加分\n绵绵的羊你真的..😭\n这个女生清洁湿巾\n并不是只能和男朋友在一起的时候用！！\n来姨妈时用它\n清洁干掉的污渍\n或者清洁日常分泌物都好用\n淡淡的蔓越莓清香\n很干净很卫生",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#绵绵的羊#湿巾",
      "#清洁湿巾",
      "#女生必备",
      "#清洁卫生"
    ]
  },
  {
    "content": "下周异地恋见面\n准备这么多应该够吧🥰",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#绵绵的羊#湿巾",
      "#清洁湿巾",
      "#女生必备",
      "#清洁卫生"
    ]
  }
].map((c, i) => ({
  id: 'p_mianmian_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '绵绵的羊小莓好湿巾', '绵绵的羊', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 百草园清清片：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const qingqingSeed = [
  {
    "content": "拜见清清片大王  啥原理不知道 总之少走30年弯路",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "也没人告诉我 这个清清片这么猛啊  那我之前走过的弯路都算什么",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "拜见清清片大王 小的出差就靠你了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "时间：睡前 谁懂啊 💩一座小山的快乐",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "拜见清清片大王  时间：睡前 谁懂啊 💩一座小山的快乐",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "我滴老天奶呀\n比德芙还丝滑\n幸好在商场里\n全清🈳了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "时间:大餐后\n结果:巨粑💩\n总结:爽翻了!!😳",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "也就吃了两颗\n三天的库存都给清了\n爽翻了😎\n清清片还挺权威的",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "我的老天奶!\n是什么原理啊!\n再也不用在厕所蹲到腿麻了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "清清片你是要考研吗\n清库存这么🐮\n🚽都懵了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "丝滑到怀疑人生\n3天库存清了\n给商场🚽整懵了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "也就吃了2颗\n3天的库存全给整出去了!!\n清清片你还是太权威了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "我勒个青天大老爷!!\n这可是3天的库存啊\n全出去了!爽",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "本来清清片已经够猛了\n再加上东方🍂\n谁懂啊\n我妈以为我天天吃草",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "替你们试过了\n也就吃了两粒\n要我说清库存还得是你\n你真牛!",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "下班之后\n给身体来点\"松绑\"\n💩到临头\n是最踏实的小确幸",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "夏天倒计时了\n赶紧给自己安排上了清清片\n➕干净饮食\n一个月后\n我将加入更权威的圈子!",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "谁懂啊\n不知道的还以为\n我荒野求生呢!\n我将进入更权威的圈子",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "你永远可以相信\n大馋丫头们的选品能力\n只要它不停产我就一直回购\n马上夏天了\n我要把之前输的都赢回来‼️",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "清清片你别太离谱\n我妈以为没钱吃饭了\n真的夯爆了!!",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  },
  {
    "content": "你一句是不是断粮了?!\n就知道我的努力没有白费\n全绿的成分\n你看看现在才啥价啊",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#清清片",
      "#吃货必备",
      "#好物推荐",
      "#亲测分享",
      "#百草园清清片"
    ]
  }
].map((c, i) => ({
  id: 'p_qingqing_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '百草园清清片', '百草园', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 珀芙研油敏霜：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const youminSeed = [
  {
    "content": "用过珀芙研的姐妹们\n都知道它家的油敏霜\n现在只要这个价！\n恨不得找全家人来帮我买",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "一代人有一代人的鸡蛋要抢‼️\n球球你了\n原先大几百的价格\n现在到手居然才这个价格\n恨不得找我所有闺蜜来薅",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "油敏肌！别再乱涂面霜了！\n试试珀芙研这个屏安油敏修护霜\n真的太懂我们了！\n又油又敏、泛红长痘、毛孔粗大\n用它就对了\n控油、疏通、舒缓、修护一步到位",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "早上涂完到下午\n脸都还是清清爽爽的\n油皮姐妹听我的\n珀芙研屏安霜\n让你知道 什么叫\"哑门永存\"",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "油敏肌别再乱用面霜啦！\n快试试这个\n珀芙研屏安油敏修护霜\n一瓶=控油+疏通+舒缓+修护\n脸蛋水润又细腻\n素颜都敢直接怼原相机了！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "26块奶茶我犹犹豫豫\n这个价的珀芙研油敏霜\n我一次买3瓶！\n不为别的 就为了夏天\n和crush去海边素颜也能打",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "好消息：\n本来只想用它保湿\n没想到修护敏敏还很牛\n坏消息：\n素颜出门被追着要vx",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  },
  {
    "content": "油敏肌姐妹👭\n千万别染上这玩意\n脸又油又敏爱闹小脾气的\n越用它越爽\n珀芙研屏安油敏修护霜\n早晚随便涂一涂\n好皮肤养出来!",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#油敏霜",
      "#珀芙研",
      "#护肤",
      "#好皮肤养出来",
      "#修护霜"
    ]
  }
].map((c, i) => ({
  id: 'p_youmin_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研油敏霜', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 益美滋润喉糖：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const runhouSeed = [
  {
    "content": "听说抽完🚬\n吃润喉糖对嗓子好\n就给你买了益美滋无糖清润糖",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "爱大概就是知道我上课\n如果大声讲话会嗓子不舒服\n所以给我的润喉糖就没断过",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "爱从来不是克制\n知道他爱抽🚬\n所以给他买的益美滋无糖清润糖\n从来没断过~",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "可惜你的嗓子\n不干不痒不卡弹\n体会不到这个\n益美滋无糖清润糖的含金量\n吃一颗就有茅塞顿开的感觉\n之前买的胖大海\n我果断都扔了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "不说爱\n但车里、办公室、家里\n他随手能摸到的润喉糖从没缺过",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "知道我无辣不欢\n隔天嗓子会很不舒服\n马上给我准备了润喉糖\n我恨不得向全世界炫耀",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "还好车上有它\n每次约会前来一颗\n嘴巴香香甜甜真的很加分\ncrush忍不住凑过来多亲几口\n谁能拒绝一个樱花花香的嘴唇💋呀",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "我惊了！\n就含了两颗\n对象说连呼吸都带着樱花味\n追着要贴贴😘",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "吃完螺蛳粉\n被人追着问嘴里的\n樱花花香哪来的\n谁会告诉你是这个无糖清润糖\n连打啵啵都是自带花香🌸",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "你一句\"嘴巴怎么老是香香的\"\n我就知道\n益美滋口气清新薄荷糖没白囤！\n随便含一颗\n清清凉凉的张嘴都飘着香味\ncrush都忍不住靠近",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "嘴巴香香的小秘诀\n随时随地含一颗\ncrush见面每次都忍不住亲亲",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "买给平时话多\n还\"云中吐雾\"的枕边搭子！\n终于不用再享受\n他的\"榴莲嘴\"了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "你一句\"嘴巴是不是喷香水了\"\n我就暗爽这个清润糖买对了\n吃完打啵啵🥰都是香香的\n办公室同事追着我要链接\n老板以为我天天生啃鲜花🌹",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "有人嫌你抽🚬臭\n有人给你买润喉糖\n怕你嗓子不舒服",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "有人嫌弃你抽🚬臭\n有人悄悄备好润喉糖\n只惦记你嗓子干不舒服\n有人嫌弃你抽🚬\n唯独有人心疼你嗓子干\n常备润喉糖\n温柔藏在细节里",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "有人嫌你抽🚬一身臭味躲远\n有人默默备好润喉糖\n心疼你嗓子难受\n旁人只反感你抽🚬的味道\n真心人惦记你喉咙干\n随身带润喉糖\n清凉舒爽，呵护你的嗓子",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  },
  {
    "content": "总有人嫌弃你抽🚬味道难闻\n真正疼你的人\n只会怕你抽🚬伤嗓子\n默默备好润喉糖",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#益美滋",
      "#清润糖",
      "#口气清新",
      "#润喉糖",
      "#香体糖",
      "#薄荷糖",
      "#约会神器"
    ]
  }
].map((c, i) => ({
  id: 'p_runhou_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '益美滋润喉糖', '益美滋', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 洁比兔洗护液：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const xihuSeed = [
  {
    "content": "可惜你不是热恋期\n不懂这个的含金量\n\"战斗前\"用它\n香香甜甜的柑橘味\ncrush恨不得抱着啃\n被子里都是甜丝丝的",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "可惜你不是热恋期\n不懂洁比兔洗护液的含金量\n洗完香香的\n生理性喜欢buff叠满\n男朋友黏人程度10000000%",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "昨晚我坐在他腿上\n他突然凑过来闻我\n当时我心一紧\n结果他说我好香\n谢谢你洁比兔\n甜甜的恋爱也轮到我了🥰",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "原来生理性喜欢\n也可以作弊\n就这个洁比兔益生菌洗护液\n淡淡蔓越莓香\n男朋友问怎么还喷香水\n真连香水钱都省了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "啊啊啊啊啊！！\n洁比兔你真牛\n恋爱期每天都在用的\n益生菌洗护液\n每天晚上用它洗一洗\n不仅干净还很好闻\n那天老公竟然问\n\"你怎么到处都是香香的\"\n这个味道用一次都会爱上！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "男朋友不知道\n我们女孩子心里要有点数啊！！\n运动完女生是不能直接用清水冲的\n真的建议我们女孩子\n都让对象去买这个\n洁比兔家的益生菌洗护液\n每一瓶里面都含有100亿益生菌\n刚刚用它洗完清清爽爽真的巨舒服！！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "一个烫知识!!\n私处护理不能只用清水清洁\n就这个洁比兔益生菌洗护液\n一瓶里面\n就有100亿益生菌\n守护着我们女生\n温和不刺激\n用完安全感拉满!",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "你一句\"有点味儿\"\n我赶紧下单洁比兔蔓越莓洗液\n随便洗洗\n就是甜甜的蔓越莓味\n男友也忍不住夸\n这个真的有点东西..",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "他突然躺我腿上 \n我下意识想躲\n结果他说:宝宝你好香\n谢谢洁比兔\n终于不用再尴尬了!\n洗完香香润润 清爽又自信~",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  },
  {
    "content": "你说我睡过的被子好香\n我再也没换过\n闻一次 爱一辈子",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#洁比兔",
      "#女生必备",
      "#卫生清洁",
      "#亲测分享",
      "#好物推荐"
    ]
  }
].map((c, i) => ({
  id: 'p_xihu_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '洁比兔洗护液', '洁比兔', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

// 珀芙研面膜：用户整理后内置文案（thumb-up=出单，check=用过；仅末尾标记生效，行内表情保留；末尾 # 行为指定话题
const mianmoSeed = [
  {
    "content": "可惜你脸不干不敏\n不懂这个修护面膜有多牛！\n每晚随便敷一敷我勒个豆！\n小脸巨嫩巨水灵\n现在这个价到手 20 片！\n这羊毛不薅真亏大了！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "知道你不缺面膜\n但珀芙研这波操作真的\n不得不囤啊～\n每周敷个两三次\n我勒个豆\n皮肤巨嫩巨水灵💧\n素颜补个口红就出门了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "舒缓 + 修护 + 胶原\n我勒个豆 珀芙研你是要\n考研吗？！\n日常随便敷一敷\n冰冰凉凉的很舒服\n敷完小脸稳得一批\n巨嫩巨水灵💦",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "\"对不起了前男友\n下次遇见\n我会高傲的不认识你\"",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "皮肤不稳定？\n你可以永远相信\n珀芙研三型胶原蛋白面膜\n敷完又嫩又光滑\n皮肤状态越来越稳定",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "皮肤闹情绪的时候\n我都会想到它\n珀芙研三型胶原蛋白面膜\n冰冰凉凉敷一片\n用完脸蛋舒服不少\n夏天真的离不开",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研你家不想挣钱了啊\n之前花好几百买的\n舒缓修护面膜\n现在官旗大促做活动\n到手才这价？！\n恨不得找 800 个妹妹来抢！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "我妈总说脸干得绷\n我就偷偷给她囤了\n珀芙研胶原蛋白面膜\n天天叮嘱她别忘了敷！\n长大后换我来宠你🥰\n哪怕隔着千里\n也要让你的脸水水嫩嫩",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "别等皮肤变成核桃以后\n才想起来补水\n夏天会惩罚\n每一个不补水的姐妹\n日常敷一敷\n直接喝饱水",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "好你个珀芙研胶原面膜\n竟然背刺我\n之前一盒 99 的时候舍不得买\n现在这个价格不要卷！\n姐妹圈都在狂囤\n连夜下单，怕你断货",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "我是真没想到！！\n珀芙研的面膜也出来搞活动了\n之前买的那么贵\n现在 99 到手 30 片\n错过真的就没了",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研 30/30 片！\n珀芙研 30/30 片！\n珀芙研 30/30 片！\n珀芙研 30/30 片！\n珀芙研 30/30 片！\n早上敷！晚上敷！\n提亮嫩肤嘎嘎牛",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研我真的泪目\n我刚 35 买 6 片面膜\n现在 99 到手 30 片\n这羊毛谁不心动啊！！！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "可惜你的脸\n不会闹情绪\n不干也不起皮\n不懂珀芙研补水面膜的含金量\n随便一敷\n这脸蛋又细腻又稳定\n赶紧去薅羊毛",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "你一句 \"不抹粉了\"\n我就知道珀芙研面膜用对了\n日常随便敷敷\n素颜都被夸亮到反光",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "面膜真的很贵吗\n用空一盒又一盒\n99到手一斤多\n从熬夜蜡黄脸到现在这样\n里面的甜只有我自己知道",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研你退我钱吧！\n现在这个价到手这么多\n我真的哭😭",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#面膜",
      "#护肤",
      "#补水",
      "#好皮肤养出来"
    ]
  }
].map((c, i) => ({
  id: 'p_mianmo_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研面膜', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

const doboSeed = []

const xiuhuaxiaoSeed = [
  {
    "content": "要不是只能买一单\n我能给你薅破产\n珀芙研真有你的\n小样正装量拿出来卖！！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "用过珀芙研的姐妹们\n都知道他家修护霜什么价\n现在小样正装量\n才这个价格\n你告诉我真的不薅嘛！！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "一代人有一代人的鸡蛋要抢\n啊哈哈啊哈哈哈～\n珀芙研真🐮\n这个价和白捡有什么区别！",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "四条腿的男人好找\n珀芙研10支修护小样\n只要这个价\n快点来薅！🥺\n✅",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "彩票中奖可以错过\n但是10支修护霜100g\n这个价格\n我是真不确定还能多\n恨不得找我闺蜜帮我来囤",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "对象一抓一大把\n珀芙研修护霜小样\n错过就没了\n修护维稳一把好手\n敏肌直接锁死",
    "hasOrder": false,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "珀芙研！！\n还得是你啊\n放大招了\n10 支小样正装量\n到手只要这个价格\n真的太香了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "对象一抓一大把\n但珀芙研修护霜小样\n真不是天天有\n10支体验装\n到手才这个价格\n姐妹们别犹豫\n这种活动错过可真要等下次了",
    "hasOrder": true,
    "used": true,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "别怪我没提醒你\n珀芙研修护霜小样\n这波活动太香了\n10支到手\n够用好一阵子\n关键价格还这么友好\n刷到的先薅再说",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "对象可以慢慢找\n珀芙研修护霜小样\n错过真的要拍大腿\n10支体验装\n到手才这个价\n用过的姐妹都知道\n这种活动不是天天有\n看到赶紧冲！",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  },
  {
    "content": "对不起了珀芙研\n5折券我抢到了",
    "hasOrder": false,
    "used": false,
    "topics": [
      "#珀芙研",
      "#修护霜",
      "#护肤",
      "#保湿",
      "#好皮肤养出来"
    ]
  }
].map((c, i) => ({
  id: 'p_xiuhuaxiao_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '珀芙研修护霜小样', '珀芙研', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

const jiebiwetSeed = [
  { content: `男朋友不知道~\n咱们心里也要有点数\n女生是不能用纸巾擦的\n真的建议所有女生都去\n让对象买这个洁比兔的\n蔓越莓益生菌清洁湿巾\n淡淡的蔓越莓香满满的\n精华99.9%的擦除率\n擦完可以放心倒头就睡`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `男朋友问“喷的什么香水”\n我滴妈!什么都没喷\n洁比兔!你真行\n满满的精华\n淡淡的蔓越莓越闻越上头\n99.9%的擦除率擦完到头就睡`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `男朋友不知道~\n咱们心里也要有点数\n女生日常可不能乱擦\n真的建议所有女生都去\n让对象入手\n洁比兔蔓越莓益生菌清洁湿巾\n淡淡蔓越莓清香超治愈\n满满精华柔软亲肤\n99.9%擦去率用完\n清清爽爽安心入睡😴`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `能贴心考虑到清洁的男人\n远比只会买小雨伞的靠谱\n你得分清对他好和对你好的不同\n被认真对待和被敷衍\n从来都是两种结局\n爱你的人会自觉照顾你~`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `🥰🥰突然发现\n女朋友一直在用的\n居然是洁比兔家的蔓越莓湿巾\n淡淡的蔓越莓清香\n女生是不能用普通干纸巾擦的\n真的建议所有女生都去用\n每次擦完都可以倒头就睡了💤`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `别再被"对你好"的假象骗了\n只知道买小雨伞的是敷衍\n主动给你备私护湿巾的\n才是真的为你着想爱你的人\n连细节都在说爱你`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `一句“你喷香水了’\n我就知道洁比兔的清洁湿巾\n用对了\n满满的精华和蔓越莓清香~\n真的建议所有女生都去用\n每次擦完都可以倒头就睡了💤`, hasOrder: true, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `记住了!\n懂给你做清洁善后的男人\n比只买小雨伞的靠谱太多\n别混清对他好和对你好\n认真是真心，敷衍是应付\n爱你的人会自觉把你放心上照顾`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `每次看到男朋友\n给我备的洁比兔清洁湿巾\n说不上来的感动\n淡淡的蔓越莓香很好闻\n99.9%的擦除率\n擦完可以倒头就睡\n他没有只给自己备小雨伞\n而是把我也照顾的很好\n他的爱永远拿得出手`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
  { content: `他给我准备的不只是小浪漫\n还有洁比兔清洁湿巾\n每次看到都会觉得\n原来被认真照顾\n是这种感觉🥰`, hasOrder: false, used: true, topics: ["#洁比兔","#温和清洁","#卫生湿巾","#亲测分享","#女生必备"] },
].map((c, i) => ({
  id: 'p_jiebitudushijin_c' + (i + 1),
  content: c.content,
  topics: c.topics.length ? c.topics : generateTopics(c.content, '洁比兔 湿巾', '洁比兔', DEFAULT_SENSITIVE_WORDS),
  style: '',
  used: c.used,
  usedDate: null,
  hasOrder: c.hasOrder,
  createdAt: Date.now(),
}))

const defaultData = {
  products: [
    { id: 'p_jiebiwet', name: '洁比兔 湿巾', brand: '洁比兔', category: '其他', createdAt: Date.now(), copies: jiebiwetSeed },

    { id: 'p_xihu', name: '洁比兔洗护液', brand: '洁比兔', category: '洗护', createdAt: Date.now(), copies: xihuSeed },
    { id: 'p_weite', name: '维特健灵祛湿清', brand: '维特健灵', category: '保健品', createdAt: Date.now(), copies: weiteSeed },
    { id: 'p_shiqin', name: '维特健灵湿轻饮', brand: '维特健灵', category: '保健品', createdAt: Date.now(), copies: shiqinSeed },
    { id: 'p_shiqinyu', name: '维特健灵湿轻浴', brand: '维特健灵', category: '保健品', createdAt: Date.now(), copies: shiqinYuSeed },
    { id: 'p_coffee', name: 'PH地中海咖啡', brand: 'PH', category: '饮品', createdAt: Date.now(), copies: coffeeSeed },
    { id: 'p_jiemao', name: '植研加睫毛胶水', brand: '植研加', category: '美妆', createdAt: Date.now(), copies: jiemaoSeed },
    { id: 'p_mianmian', name: '绵绵的羊小莓好湿巾', brand: '绵绵的羊', category: '其他', createdAt: Date.now(), copies: mianmianSeed },
    { id: 'p_xiuhuazheng', name: '珀芙研修护霜正装', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: xiuhuazhengSeed },
    { id: 'p_xiuhuaxiao', name: '珀芙研修护霜小样', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: xiuhuaxiaoSeed },
    { id: 'p_lengmo', name: '珀芙研冷膜', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: lengmoSeed },
    { id: 'p_mianmo', name: '珀芙研面膜', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: mianmoSeed },
    { id: 'p_shanguang', name: '珀芙研闪光棒', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: shanguangSeed },
    { id: 'p_tuimel', name: '褪黑素', brand: '', category: '保健品', createdAt: Date.now(), copies: tuimelSeed },
    { id: 'p_qingqing', name: '百草园清清片', brand: '百草园', category: '保健品', createdAt: Date.now(), copies: qingqingSeed },
    { id: 'p_youmin', name: '珀芙研油敏霜', brand: '珀芙研', category: '护肤', createdAt: Date.now(), copies: youminSeed },
    { id: 'p_runhou', name: '益美滋润喉糖', brand: '益美滋', category: '食品', createdAt: Date.now(), copies: runhouSeed },
    { id: 'p_olly', name: 'olly女维', brand: 'OLLY', category: '保健品', createdAt: Date.now(), copies: ollySeed }
  ],
  samples: [
  { id:'s_001', name:'冰格', account:'广东刘亦菲', receiveDate:'2026-04-17', deadline:'2026-05-02', remark:'', status:'un_arrived' },
  { id:'s_002', name:'口罩', account:'广东刘亦菲', receiveDate:'2026-04-18', deadline:'2026-05-03', remark:'', status:'un_arrived' },
  { id:'s_003', name:'柳丝木洁面乳', account:'广东刘亦菲', receiveDate:'2026-05-07', deadline:'2026-05-22', remark:'', status:'un_arrived' },
  { id:'s_004', name:'柳丝木洁颜油', account:'广东刘亦菲', receiveDate:'2026-05-20', deadline:'2026-06-04', remark:'', status:'un_arrived' },
  { id:'s_005', name:'雾犀牙膏', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'un_arrived' },
  { id:'s_006', name:'植研加睫毛胶水新', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-06-16', deadline:'2026-07-01', remark:'3条', status:'published' },
  { id:'s_007', name:'造物者 小美', account:'广东刘亦菲', receiveDate:'2026-05-13', deadline:'2026-05-28', remark:'3条', status:'published' },
  { id:'s_008', name:'一次性内裤', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_009', name:'珀芙研等渗面膜', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_010', name:'珀芙研蛋白胶原面膜', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-03', deadline:'2026-05-18', remark:'', status:'published' },
  { id:'s_011', name:'珀芙研油敏霜', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_012', name:'珀芙研闪光棒', account:'广东刘亦菲', receiveDate:'2026-05-03', deadline:'2026-05-18', remark:'', status:'published' },
  { id:'s_013', name:'珀芙研修护霜小样', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-16', deadline:'2026-05-31', remark:'', status:'published' },
  { id:'s_014', name:'珀芙研冷膜', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-03', deadline:'2026-05-18', remark:'', status:'published' },
  { id:'s_015', name:'珀芙研修护霜', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-03', deadline:'2026-05-18', remark:'', status:'published' },
  { id:'s_016', name:'衣物香氛挂件', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-04-24', deadline:'2026-05-09', remark:'', status:'published' },
  { id:'s_017', name:'浮汀遮瑕液', account:'广东刘亦菲', receiveDate:'2026-05-16', deadline:'2026-05-31', remark:'出单 佣金10%', status:'published' },
  { id:'s_018', name:'护魔手机壳', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'出单 佣金10%', status:'published' },
  { id:'s_019', name:'祛湿清', accounts:['广东刘亦菲','努力成为富婆'], account:'广东刘亦菲', receiveDate:'2026-03-01', deadline:'2026-03-16', remark:'', status:'published' },
  { id:'s_020', name:'植研加睫毛胶水旧', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-06-24', deadline:'2026-07-09', remark:'', status:'published' },
  { id:'s_021', name:'讯姆钢化膜', account:'广东刘亦菲', receiveDate:'2026-03-16', deadline:'2026-03-31', remark:'', status:'published' },
  { id:'s_022', name:'袋鼠妈妈沐浴露洗发水', account:'广东刘亦菲', receiveDate:'2026-04-27', deadline:'2026-05-12', remark:'', status:'published' },
  { id:'s_023', name:'手持风扇', account:'广东刘亦菲', receiveDate:'2026-03-23', deadline:'2026-04-07', remark:'', status:'published' },
  { id:'s_024', name:'绵绵的羊', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-04-28', deadline:'2026-05-13', remark:'', status:'published' },
  { id:'s_025', name:'完美日记唇釉', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_026', name:'纽益宝鱼油', account:'广东刘亦菲', receiveDate:'2026-04-28', deadline:'2026-05-13', remark:'', status:'published' },
  { id:'s_027', name:'宝玑米脱毛膏', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-04-28', deadline:'2026-05-13', remark:'', status:'published' },
  { id:'s_028', name:'生理盐水', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'un_arrived' },
  { id:'s_029', name:'无界香水', account:'广东刘亦菲', receiveDate:'', deadline:'', remark:'', status:'un_arrived' },
  { id:'s_030', name:'ph咖啡', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-07', deadline:'2026-05-22', remark:'', status:'published' },
  { id:'s_031', name:'宁心', accounts:['广东刘亦菲','晚梨不吃梨'], account:'广东刘亦菲', receiveDate:'2026-05-01', deadline:'2026-05-16', remark:'', status:'published' },
  { id:'s_032', name:'倍加洁牙刷', account:'晚梨不吃梨', receiveDate:'2026-05-11', deadline:'2026-05-26', remark:'', status:'published' },
  { id:'s_033', name:'脆升升礼盒', account:'晚梨不吃梨', receiveDate:'2026-05-16', deadline:'2026-05-31', remark:'', status:'published' },
  { id:'s_034', name:'滴露消毒液', account:'晚梨不吃梨', receiveDate:'2026-05-17', deadline:'2026-06-01', remark:'', status:'published' },
  { id:'s_035', name:'珀莱雅', account:'晚梨不吃梨', receiveDate:'2026-05-17', deadline:'2026-06-01', remark:'', status:'published' },
  { id:'s_036', name:'答非冰感毛巾', account:'晚梨不吃梨', receiveDate:'2026-06-03', deadline:'2026-06-18', remark:'', status:'published' },
  { id:'s_037', name:'润培护发精油', account:'晚梨不吃梨', receiveDate:'2026-06-04', deadline:'2026-06-19', remark:'', status:'published' },
  { id:'s_038', name:'皮带', account:'晚梨不吃梨', receiveDate:'2026-06-04', deadline:'2026-06-19', remark:'', status:'published' },
  { id:'s_040', name:'后谷咖啡', account:'晚梨不吃梨', receiveDate:'2026-06-05', deadline:'2026-06-20', remark:'', status:'published' },
  { id:'s_041', name:'可靠冰凉毛巾', account:'晚梨不吃梨', receiveDate:'2026-06-05', deadline:'2026-06-20', remark:'', status:'published' },
  { id:'s_042', name:'星帮尼湿巾', account:'晚梨不吃梨', receiveDate:'2026-06-09', deadline:'2026-06-24', remark:'', status:'published' },
  { id:'s_043', name:'官栈花胶', account:'晚梨不吃梨', receiveDate:'2026-06-09', deadline:'2026-06-24', remark:'', status:'published' },
  { id:'s_044', name:'奶酪', account:'晚梨不吃梨', receiveDate:'2026-06-09', deadline:'2026-06-24', remark:'', status:'published' },
  { id:'s_047', name:'铁剂', account:'晚梨不吃梨', receiveDate:'2026-06-24', deadline:'2026-07-09', remark:'', status:'published' },
  { id:'s_048', name:'童颜纪面膜', account:'晚梨不吃梨', receiveDate:'2026-06-26', deadline:'2026-07-11', remark:'', status:'published' },
  { id:'s_049', name:'泥巴派', account:'晚梨不吃梨', receiveDate:'2026-06-26', deadline:'2026-07-11', remark:'', status:'published' },
  { id:'s_050', name:'百草妈咪洁面泡沫', account:'晚梨不吃梨', receiveDate:'2026-06-16', deadline:'2026-07-01', remark:'', status:'published' },
  { id:'s_051', name:'一页精华', account:'晚梨不吃梨', receiveDate:'2026-06-16', deadline:'2026-07-01', remark:'', status:'published' },
  { id:'s_052', name:'丹泊沐浴露', account:'晚梨不吃梨', receiveDate:'2026-06-16', deadline:'2026-07-01', remark:'', status:'published' },
  { id:'s_053', name:'生理盐水湿巾', account:'晚梨不吃梨', receiveDate:'2026-06-16', deadline:'2026-07-01', remark:'', status:'published' },
  { id:'s_055', name:'祛湿轻', account:'晚梨不吃梨', receiveDate:'2026-03-01', deadline:'2026-03-16', remark:'', status:'published' },
  { id:'s_056', name:'洁比兔 湿巾', account:'晚梨不吃梨', receiveDate:'2026-03-24', deadline:'2026-04-08', remark:'', status:'published' },
  { id:'s_057', name:'洁比兔益生菌洗液', account:'晚梨不吃梨', receiveDate:'2026-03-24', deadline:'2026-04-08', remark:'', status:'published' },
  { id:'s_060', name:'纯耕六味地黄丸', account:'晚梨不吃梨', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_061', name:'纯耕黄精人参', account:'晚梨不吃梨', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_067', name:'柏芙妍油敏霜', account:'晚梨不吃梨', receiveDate:'2026-05-16', deadline:'2026-05-31', remark:'', status:'published' },
  { id:'s_068', name:'珂拉琪唇釉礼盒', account:'晚梨不吃梨', receiveDate:'2026-05-13', deadline:'2026-05-28', remark:'2条起投', status:'published' },
  { id:'s_069', name:'润培沐浴露', account:'晚梨不吃梨', receiveDate:'2026-05-18', deadline:'2026-06-02', remark:'', status:'published' },
  { id:'s_070', name:'倍爱健', account:'晚梨不吃梨', receiveDate:'2026-05-11', deadline:'2026-05-26', remark:'', status:'published' },
  { id:'s_071', name:'fiboo富铁软糖', account:'晚梨不吃梨', receiveDate:'2026-04-28', deadline:'2026-05-13', remark:'', status:'published' },
  { id:'s_072', name:'美那有营养软糖', account:'晚梨不吃梨', receiveDate:'2026-04-29', deadline:'2026-05-14', remark:'', status:'published' },
  { id:'s_073', name:'香蕉饮', accounts:['晚梨不吃梨','努力成为富婆'], account:'晚梨不吃梨', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_074', name:'olly女维', accounts:['晚梨不吃梨','努力成为富婆'], account:'晚梨不吃梨', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_075', name:'olly褪黑素', accounts:['晚梨不吃梨','努力成为富婆'], account:'晚梨不吃梨', receiveDate:'2026-04-23', deadline:'2026-05-08', remark:'', status:'published' },
  { id:'s_076', name:'洗衣凝珠', account:'晚梨不吃梨', receiveDate:'2026-05-05', deadline:'2026-05-20', remark:'', status:'published' },
  { id:'s_077', name:'茵缇玛', account:'晚梨不吃梨', receiveDate:'2026-05-06', deadline:'2026-05-21', remark:'', status:'published' },
  { id:'s_078', name:'苏卡咖啡', account:'晚梨不吃梨', receiveDate:'2026-05-05', deadline:'2026-05-20', remark:'', status:'published' },
  { id:'s_080', name:'斯维诗液体钙', account:'晚梨不吃梨', receiveDate:'2026-03-26', deadline:'2026-04-10', remark:'', status:'abandoned' },
  { id:'s_115', name:'无糖清凉糖', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_116', name:'香体糖', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_119', name:'西梅软糖', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_120', name:'红花贴', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_121', name:'巧尼芙', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'un_arrived' },
  { id:'s_123', name:'健美生复合维B', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'un_arrived' },
  { id:'s_124', name:'洛神月褪黑素', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'published' },
  { id:'s_125', name:'重颜纪面膜', account:'晚梨不吃梨', receiveDate:'2026-06-26', deadline:'2026-07-11', remark:'', status:'un_arrived' },
  { id:'s_127', name:'洁比兔湿厕纸', account:'晚梨不吃梨', receiveDate:'2026-03-24', deadline:'2026-04-08', remark:'', status:'published' },
  { id:'s_128', name:'南瓜茶', account:'努力成为富婆', receiveDate:'', deadline:'', remark:'', status:'un_arrived' }
],
  transactions: [
    { id: 'seed_tx_e001', type: 'expense', category: 'other_expense', account: '', amount: 3.85, date: '', remark: '玻璃杯', createdAt: 0 },
    { id: 'seed_tx_i001', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 500.0, date: '2026-01-15', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e002', type: 'expense', category: 'prop', account: '', amount: 7.92, date: '', remark: '平板支架', createdAt: 0 },
    { id: 'seed_tx_i002', type: 'income', category: 'commission', account: '', amount: 50.0, date: '2026-02-04', remark: '洗发水稿费', createdAt: 0 },
    { id: 'seed_tx_e003', type: 'expense', category: 'prop', account: '', amount: 2.41, date: '', remark: '相框', createdAt: 0 },
    { id: 'seed_tx_i003', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 500.0, date: '2026-02-22', remark: '广东刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e004', type: 'expense', category: 'other_expense', account: '', amount: 17.33, date: '', remark: '墙面纸', createdAt: 0 },
    { id: 'seed_tx_i004', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 143.0, date: '2026-02-28', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e005', type: 'expense', category: 'other_expense', account: '', amount: 8.0, date: '', remark: '英文杂志', createdAt: 0 },
    { id: 'seed_tx_i005', type: 'income', category: 'sample', account: '', amount: 49.0, date: '2026-03-02', remark: 'TT香水', createdAt: 0 },
    { id: 'seed_tx_e006', type: 'expense', category: 'other_expense', account: '', amount: 8.39, date: '', remark: '向日葵', createdAt: 0 },
    { id: 'seed_tx_i006', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 126.62, date: '2026-03-03', remark: '广东刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e007', type: 'expense', category: 'other_expense', account: '', amount: 10.77, date: '', remark: '桌布', createdAt: 0 },
    { id: 'seed_tx_i007', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 560.0, date: '2026-03-12', remark: '广东刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e008', type: 'expense', category: 'other_expense', account: '', amount: 40.0, date: '', remark: '咖啡杯', createdAt: 0 },
    { id: 'seed_tx_i008', type: 'income', category: 'commission', account: '', amount: 40.0, date: '2026-03-12', remark: '橘朵混剪', createdAt: 0 },
    { id: 'seed_tx_e009', type: 'expense', category: 'other_expense', account: '', amount: 980.0, date: '', remark: '会员', createdAt: 0 },
    { id: 'seed_tx_i009', type: 'income', category: 'sample', account: '', amount: 37.6, date: '2026-03-12', remark: '伏湿膏样品', createdAt: 0 },
    { id: 'seed_tx_e010', type: 'expense', category: 'prop', account: '', amount: 66.0, date: '', remark: '拍摄支架', createdAt: 0 },
    { id: 'seed_tx_i010', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 461.36, date: '2026-03-16', remark: '广东刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e011', type: 'expense', category: 'other_expense', account: '', amount: 33.3, date: '', remark: '百度会员', createdAt: 0 },
    { id: 'seed_tx_i011', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 359.11, date: '2026-03-16', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e012', type: 'expense', category: 'other_expense', account: '', amount: 108.0, date: '', remark: '剪映会员', createdAt: 0 },
    { id: 'seed_tx_i012', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 112.73, date: '2026-03-16', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e013', type: 'expense', category: 'prop', account: '', amount: 49.9, date: '', remark: '广角镜', createdAt: 0 },
    { id: 'seed_tx_i013', type: 'income', category: 'sample', account: '', amount: 18.8, date: '2026-03-20', remark: '奈斯帝漱口水+牛油果卸妆膏', createdAt: 0 },
    { id: 'seed_tx_e014', type: 'expense', category: 'other_expense', account: '', amount: 69.0, date: '', remark: '散热器', createdAt: 0 },
    { id: 'seed_tx_i014', type: 'income', category: 'sample', account: '', amount: 39.4, date: '2026-03-23', remark: '燃燃片', createdAt: 0 },
    { id: 'seed_tx_e015', type: 'expense', category: 'prop', account: '', amount: 24.0, date: '', remark: '挂脖支架', createdAt: 0 },
    { id: 'seed_tx_i015', type: 'income', category: 'sample', account: '', amount: 39.4, date: '2026-03-23', remark: '仁和洗液', createdAt: 0 },
    { id: 'seed_tx_e016', type: 'expense', category: 'prop', account: '', amount: 101.75, date: '', remark: '小天支架', createdAt: 0 },
    { id: 'seed_tx_i016', type: 'income', category: 'sample', account: '', amount: 30.0, date: '2026-03-23', remark: '颜必科防晒', createdAt: 0 },
    { id: 'seed_tx_e017', type: 'expense', category: 'prop', account: '', amount: 246.0, date: '', remark: '射灯', createdAt: 0 },
    { id: 'seed_tx_i017', type: 'income', category: 'sample', account: '', amount: 44.4, date: '2026-03-25', remark: '宁心褪黑素', createdAt: 0 },
    { id: 'seed_tx_e018', type: 'expense', category: 'prop', account: '', amount: 586.0, date: '', remark: '球形灯', createdAt: 0 },
    { id: 'seed_tx_i018', type: 'income', category: 'commission', account: '', amount: 200.0, date: '2026-03-25', remark: '亿佰天益生菌稿费', createdAt: 0 },
    { id: 'seed_tx_e019', type: 'expense', category: 'prop', account: '', amount: 124.68, date: '', remark: '餐边柜', createdAt: 0 },
    { id: 'seed_tx_i019', type: 'income', category: 'sample', account: '', amount: 24.4, date: '2026-03-26', remark: '丽得姿面膜', createdAt: 0 },
    { id: 'seed_tx_e020', type: 'expense', category: 'other_expense', account: '', amount: 68.5, date: '', remark: '绿植', createdAt: 0 },
    { id: 'seed_tx_i020', type: 'income', category: 'sample', account: '', amount: 24.4, date: '2026-03-28', remark: '仁和足贴', createdAt: 0 },
    { id: 'seed_tx_e021', type: 'expense', category: 'prop', account: '', amount: 41.46, date: '', remark: '墙纸', createdAt: 0 },
    { id: 'seed_tx_i021', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 80.28, date: '2026-03-31', remark: '广东刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e022', type: 'expense', category: 'other_expense', account: '', amount: 26.0, date: '', remark: '花束', createdAt: 0 },
    { id: 'seed_tx_i022', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 168.09, date: '2026-03-31', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e023', type: 'expense', category: 'other_expense', account: '', amount: 14.8, date: '', remark: '无火香薰', createdAt: 0 },
    { id: 'seed_tx_i023', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 94.94, date: '2026-03-31', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e024', type: 'expense', category: 'prop', account: '', amount: 44.1, date: '', remark: '小台灯', createdAt: 0 },
    { id: 'seed_tx_i024', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 312.6, date: '2026-03-31', remark: '广东刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e025', type: 'expense', category: 'prop', account: '', amount: 7.0, date: '', remark: '地板贴', createdAt: 0 },
    { id: 'seed_tx_i025', type: 'income', category: 'commission', account: '', amount: 80.0, date: '2026-04-01', remark: '美学社洗发水稿费', createdAt: 0 },
    { id: 'seed_tx_e026', type: 'expense', category: 'prop', account: '', amount: 14.9, date: '', remark: '挂画1', createdAt: 0 },
    { id: 'seed_tx_i026', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 287.69, date: '2026-04-07', remark: '广东刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e027', type: 'expense', category: 'prop', account: '', amount: 30.6, date: '', remark: '挂画2', createdAt: 0 },
    { id: 'seed_tx_i027', type: 'income', category: 'sample', account: '', amount: 25.4, date: '2026-04-10', remark: '海洋之风牙膏', createdAt: 0 },
    { id: 'seed_tx_e028', type: 'expense', category: 'other_expense', account: '', amount: 19.5, date: '', remark: '花', createdAt: 0 },
    { id: 'seed_tx_i028', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 173.91, date: '2026-04-10', remark: '广东刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e029', type: 'expense', category: 'prop', account: '', amount: 58.0, date: '', remark: '墙纸2', createdAt: 0 },
    { id: 'seed_tx_i029', type: 'income', category: 'sample', account: '', amount: 16.4, date: '2026-04-15', remark: '海洋之风漱口水', createdAt: 0 },
    { id: 'seed_tx_e030', type: 'expense', category: 'prop', account: '', amount: 41.0, date: '', remark: '窗帘', createdAt: 0 },
    { id: 'seed_tx_i030', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 317.83, date: '2026-04-15', remark: '广东刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e031', type: 'expense', category: 'prop', account: '', amount: 20.24, date: '', remark: '肌理纸', createdAt: 0 },
    { id: 'seed_tx_i031', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 573.14, date: '2026-04-15', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e032', type: 'expense', category: 'other_expense', account: '', amount: 4.4, date: '', remark: '美甲', createdAt: 0 },
    { id: 'seed_tx_i032', type: 'income', category: 'sample', account: '', amount: 164.4, date: '2026-04-17', remark: '小粉钻鱼油', createdAt: 0 },
    { id: 'seed_tx_e033', type: 'expense', category: 'prop', account: '', amount: 144.5, date: '', remark: '墙纸3', createdAt: 0 },
    { id: 'seed_tx_i033', type: 'income', category: 'sample', account: '', amount: 24.4, date: '2026-04-17', remark: '亿佰天益生菌', createdAt: 0 },
    { id: 'seed_tx_e034', type: 'expense', category: 'prop', account: '', amount: 37.5, date: '', remark: '地毯', createdAt: 0 },
    { id: 'seed_tx_i034', type: 'income', category: 'sample', account: '', amount: 22.4, date: '2026-04-17', remark: 'ell颈纹霜', createdAt: 0 },
    { id: 'seed_tx_e035', type: 'expense', category: 'prop', account: '', amount: 38.7, date: '', remark: '墙纸4', createdAt: 0 },
    { id: 'seed_tx_i035', type: 'income', category: 'sample', account: '', amount: 34.4, date: '2026-04-18', remark: '散热器', createdAt: 0 },
    { id: 'seed_tx_e036', type: 'expense', category: 'prop', account: '', amount: 32.6, date: '', remark: '架子', createdAt: 0 },
    { id: 'seed_tx_i036', type: 'income', category: 'sample', account: '', amount: 30.0, date: '2026-04-18', remark: '美国清清片', createdAt: 0 },
    { id: 'seed_tx_e037', type: 'expense', category: 'prop', account: '', amount: 7.4, date: '', remark: '挂画', createdAt: 0 },
    { id: 'seed_tx_i037', type: 'income', category: 'sample', account: '', amount: 19.4, date: '2026-04-18', remark: 'za卸妆油', createdAt: 0 },
    { id: 'seed_tx_e038', type: 'expense', category: 'prop', account: '', amount: 7.0, date: '', remark: '果冻胶', createdAt: 0 },
    { id: 'seed_tx_i038', type: 'income', category: 'sample', account: '', amount: 48.5, date: '2026-04-20', remark: '柳丝木隔离', createdAt: 0 },
    { id: 'seed_tx_e039', type: 'expense', category: 'prop', account: '', amount: 8.8, date: '', remark: '墙纸边', createdAt: 0 },
    { id: 'seed_tx_i039', type: 'income', category: 'sample', account: '', amount: 19.5, date: '2026-04-22', remark: '达肤妍洁面', createdAt: 0 },
    { id: 'seed_tx_e040', type: 'expense', category: 'prop', account: '', amount: 24.6, date: '', remark: '灯', createdAt: 0 },
    { id: 'seed_tx_i040', type: 'income', category: 'sample', account: '', amount: 89.8, date: '2026-04-23', remark: '无湿轻', createdAt: 0 },
    { id: 'seed_tx_e041', type: 'expense', category: 'prop', account: '', amount: 8.8, date: '', remark: '口腔模型', createdAt: 0 },
    { id: 'seed_tx_i041', type: 'income', category: 'sample', account: '', amount: 75.0, date: '2026-04-23', remark: '仰寿堂', createdAt: 0 },
    { id: 'seed_tx_e042', type: 'expense', category: 'prop', account: '', amount: 29.0, date: '', remark: '补光灯', createdAt: 0 },
    { id: 'seed_tx_i042', type: 'income', category: 'sample', account: '', amount: 4.5, date: '2026-04-23', remark: '凯雅卸妆膏', createdAt: 0 },
    { id: 'seed_tx_e043', type: 'expense', category: 'prop', account: '', amount: 10.0, date: '', remark: '果冻胶2', createdAt: 0 },
    { id: 'seed_tx_i043', type: 'income', category: 'sample', account: '', amount: 39.5, date: '2026-04-23', remark: '娜丽丝防晒', createdAt: 0 },
    { id: 'seed_tx_e044', type: 'expense', category: 'prop', account: '', amount: 15.0, date: '', remark: '拍摄软件', createdAt: 0 },
    { id: 'seed_tx_i044', type: 'income', category: 'commission', account: '', amount: 20.0, date: '2026-04-29', remark: '闲鱼帮卖', createdAt: 0 },
    { id: 'seed_tx_e045', type: 'expense', category: 'prop', account: '', amount: 89.0, date: '', remark: '豆腐灯', createdAt: 0 },
    { id: 'seed_tx_i045', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 226.37, date: '2026-04-30', remark: '广东刘亦菲星川+提现', createdAt: 0 },
    { id: 'seed_tx_e046', type: 'expense', category: 'prop', account: '', amount: 56.0, date: '', remark: '墙纸5', createdAt: 0 },
    { id: 'seed_tx_i046', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 62.81, date: '2026-04-30', remark: '广东刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e047', type: 'expense', category: 'prop', account: '', amount: 21.3, date: '', remark: '露营箱', createdAt: 0 },
    { id: 'seed_tx_i047', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 987.0, date: '2026-04-30', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e048', type: 'expense', category: 'prop', account: '', amount: 8.8, date: '', remark: '墙纸边2', createdAt: 0 },
    { id: 'seed_tx_i048', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 178.97, date: '2026-04-30', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e049', type: 'expense', category: 'other_expense', account: '', amount: 25.0, date: '', remark: '美甲2', createdAt: 0 },
    { id: 'seed_tx_i049', type: 'income', category: 'sample', account: '', amount: 54.5, date: '2026-04-30', remark: '清清片中瓶', createdAt: 0 },
    { id: 'seed_tx_e050', type: 'expense', category: 'prop', account: '', amount: 11.0, date: '', remark: '灯底座', createdAt: 0 },
    { id: 'seed_tx_i050', type: 'income', category: 'sample', account: '', amount: 90.0, date: '2026-05-05', remark: '脑白金液体钙', createdAt: 0 },
    { id: 'seed_tx_e051', type: 'expense', category: 'other_expense', account: '', amount: 16.0, date: '', remark: '固态胶', createdAt: 0 },
    { id: 'seed_tx_i051', type: 'income', category: 'sample', account: '', amount: 149.5, date: '2026-05-05', remark: '清清片大瓶', createdAt: 0 },
    { id: 'seed_tx_e052', type: 'expense', category: 'prop', account: '', amount: 3.8, date: '', remark: '拍摄软件2', createdAt: 0 },
    { id: 'seed_tx_i052', type: 'income', category: 'commission', account: '', amount: 5.0, date: '2026-05-06', remark: '闲鱼帮卖', createdAt: 0 },
    { id: 'seed_tx_e053', type: 'expense', category: 'other_expense', account: '', amount: 15.0, date: '', remark: '美甲3', createdAt: 0 },
    { id: 'seed_tx_i053', type: 'income', category: 'xingchuan', account: '晚梨不吃梨', amount: 718.32, date: '2026-05-13', remark: '晚梨星川', createdAt: 0 },
    { id: 'seed_tx_e054', type: 'expense', category: 'prop', account: '', amount: 28.0, date: '', remark: '沙发布', createdAt: 0 },
    { id: 'seed_tx_i054', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 567.42, date: '2026-05-13', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e055', type: 'expense', category: 'prop', account: '', amount: 13.4, date: '', remark: '墙纸6', createdAt: 0 },
    { id: 'seed_tx_i055', type: 'income', category: 'haitao', account: '晚梨不吃梨', amount: 67.67, date: '2026-05-15', remark: '晚梨海淘', createdAt: 0 },
    { id: 'seed_tx_e056', type: 'expense', category: 'other_expense', account: '', amount: 3.7, date: '', remark: '柚子叶', createdAt: 0 },
    { id: 'seed_tx_i056', type: 'income', category: 'sample', account: '', amount: 9.5, date: '2026-05-15', remark: '贝莱健益生菌', createdAt: 0 },
    { id: 'seed_tx_e057', type: 'expense', category: 'other_expense', account: '', amount: 5.9, date: '', remark: '香水', createdAt: 0 },
    { id: 'seed_tx_i057', type: 'income', category: 'sample', account: '', amount: 72.5, date: '2026-05-15', remark: '元气达人枕头', createdAt: 0 },
    { id: 'seed_tx_e058', type: 'expense', category: 'other_expense', account: '', amount: 7.9, date: '', remark: '洗脸巾', createdAt: 0 },
    { id: 'seed_tx_i058', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 51.33, date: '2026-05-15', remark: '刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e059', type: 'expense', category: 'other_expense', account: '', amount: 3.9, date: '', remark: '维达手帕纸', createdAt: 0 },
    { id: 'seed_tx_i059', type: 'income', category: 'sample', account: '', amount: 50.0, date: '2026-05-19', remark: '柳丝木喷雾', createdAt: 0 },
    { id: 'seed_tx_e060', type: 'expense', category: 'other_expense', account: '', amount: 10.9, date: '', remark: '护手霜', createdAt: 0 },
    { id: 'seed_tx_i060', type: 'income', category: 'haitao', account: '晚梨不吃梨', amount: 88.87, date: '2026-06-01', remark: '晚梨海淘', createdAt: 0 },
    { id: 'seed_tx_e061', type: 'expense', category: 'other_expense', account: '', amount: 14.9, date: '', remark: '德佑', createdAt: 0 },
    { id: 'seed_tx_i061', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 1269.47, date: '2026-06-01', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e062', type: 'expense', category: 'other_expense', account: '', amount: 69.0, date: '', remark: '暖手宝', createdAt: 0 },
    { id: 'seed_tx_i062', type: 'income', category: 'xingchuan', account: '晚梨不吃梨', amount: 182.38, date: '2026-06-01', remark: '晚梨星川', createdAt: 0 },
    { id: 'seed_tx_e063', type: 'expense', category: 'ad', account: '', amount: 29.0, date: '', remark: '晚梨投流', createdAt: 0 },
    { id: 'seed_tx_i063', type: 'income', category: 'xingchuan', account: '广东刘亦菲', amount: 282.5, date: '2026-06-01', remark: '刘亦菲星川', createdAt: 0 },
    { id: 'seed_tx_e064', type: 'expense', category: 'ad', account: '', amount: 2.0, date: '', remark: '袜子投流', createdAt: 0 },
    { id: 'seed_tx_i064', type: 'income', category: 'haitao', account: '广东刘亦菲', amount: 107.8, date: '2026-06-01', remark: '刘亦菲海淘', createdAt: 0 },
    { id: 'seed_tx_e065', type: 'expense', category: 'other_expense', account: '', amount: 11.23, date: '', remark: '圣诞苹果', createdAt: 0 },
    { id: 'seed_tx_i065', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 342.76, date: '2026-06-01', remark: '刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e066', type: 'expense', category: 'other_expense', account: '', amount: 8.0, date: '', remark: '跑步鞋', createdAt: 0 },
    { id: 'seed_tx_i066', type: 'income', category: 'sample', account: '', amount: 14.5, date: '2026-06-02', remark: '仁和维生素', createdAt: 0 },
    { id: 'seed_tx_e067', type: 'expense', category: 'ad', account: '', amount: 76.4, date: '', remark: '充电宝投流', createdAt: 0 },
    { id: 'seed_tx_i067', type: 'income', category: 'sample', account: '', amount: 24.5, date: '2026-06-03', remark: '自然堂洗面奶', createdAt: 0 },
    { id: 'seed_tx_e068', type: 'expense', category: 'other_expense', account: '', amount: 108.2, date: '', remark: '手电筒', createdAt: 0 },
    { id: 'seed_tx_i068', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 18.12, date: '2026-06-15', remark: '晚梨海淘提现', createdAt: 0 },
    { id: 'seed_tx_e069', type: 'expense', category: 'ad', account: '', amount: 555.0, date: '', remark: '清清片投流', createdAt: 0 },
    { id: 'seed_tx_i069', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 228.61, date: '2026-06-15', remark: '刘亦菲海淘提现', createdAt: 0 },
    { id: 'seed_tx_e070', type: 'expense', category: 'other_expense', account: '', amount: 32.0, date: '', remark: '火锅', createdAt: 0 },
    { id: 'seed_tx_i070', type: 'income', category: 'withdraw', account: '努力成为富婆', amount: 335.0, date: '2026-06-15', remark: '小小号提现', createdAt: 0 },
    { id: 'seed_tx_e071', type: 'expense', category: 'other_expense', account: '', amount: 138.0, date: '', remark: '美甲4', createdAt: 0 },
    { id: 'seed_tx_i071', type: 'income', category: 'sample', account: '', amount: 30.0, date: '2026-06-15', remark: '朵梦刮毛刀', createdAt: 0 },
    { id: 'seed_tx_e072', type: 'expense', category: 'other_expense', account: '', amount: 80.0, date: '', remark: '火锅2', createdAt: 0 },
    { id: 'seed_tx_i072', type: 'income', category: 'sample', account: '', amount: 50.0, date: '2026-06-28', remark: '珀莱雅防晒', createdAt: 0 },
    { id: 'seed_tx_e073', type: 'expense', category: 'other_expense', account: '', amount: 6.75, date: '', remark: '辣椒油', createdAt: 0 },
    { id: 'seed_tx_i073', type: 'income', category: 'sample', account: '', amount: 39.5, date: '2026-06-29', remark: '润培护发精油', createdAt: 0 },
    { id: 'seed_tx_e074', type: 'expense', category: 'other_expense', account: '', amount: 86.0, date: '', remark: '火锅', createdAt: 0 },
    { id: 'seed_tx_i074', type: 'income', category: 'sample', account: '', amount: 34.5, date: '2026-06-29', remark: '彩棠遮瑕笔', createdAt: 0 },
    { id: 'seed_tx_e075', type: 'expense', category: 'prop', account: '', amount: 12.9, date: '', remark: '假袖子', createdAt: 0 },
    { id: 'seed_tx_i075', type: 'income', category: 'xingchuan', account: '晚梨不吃梨', amount: 84.73, date: '2026-06-30', remark: '晚梨星图', createdAt: 0 },
    { id: 'seed_tx_e076', type: 'expense', category: 'other_expense', account: '', amount: 8.8, date: '', remark: '美甲', createdAt: 0 },
    { id: 'seed_tx_i076', type: 'income', category: 'haitao', account: '努力成为富婆', amount: 404.04, date: '2026-06-30', remark: '富婆海淘', createdAt: 0 },
    { id: 'seed_tx_e077', type: 'expense', category: 'prop', account: '', amount: 52.66, date: '', remark: '电脑模型', createdAt: 0 },
    { id: 'seed_tx_i077', type: 'income', category: 'xingchuan', account: '广东刘亦菲', amount: 109.12, date: '2026-06-30', remark: '刘亦菲星图', createdAt: 0 },
    { id: 'seed_tx_e078', type: 'expense', category: 'prop', account: '', amount: 12.6, date: '', remark: '袖子', createdAt: 0 },
    { id: 'seed_tx_i078', type: 'income', category: 'haitao', account: '广东刘亦菲', amount: 312.07, date: '2026-06-30', remark: '刘亦菲海淘', createdAt: 0 },
    { id: 'seed_tx_e079', type: 'expense', category: 'other_expense', account: '', amount: 400.0, date: '', remark: '换电脑屏幕', createdAt: 0 },
    { id: 'seed_tx_i079', type: 'income', category: 'withdraw', account: '广东刘亦菲', amount: 231.75, date: '2026-06-30', remark: '刘亦菲提现', createdAt: 0 },
    { id: 'seed_tx_e080', type: 'expense', category: 'other_expense', account: '', amount: 130.0, date: '', remark: '内衣', createdAt: 0 },
    { id: 'seed_tx_i080', type: 'income', category: 'withdraw', account: '晚梨不吃梨', amount: 1047.0, date: '2026-06-30', remark: '晚梨提现', createdAt: 0 },
    { id: 'seed_tx_e081', type: 'expense', category: 'prop', account: '', amount: 2.0, date: '', remark: '打泡滤网', createdAt: 0 },
    { id: 'seed_tx_i081', type: 'income', category: 'sample', account: '', amount: 9.5, date: '2026-07-06', remark: '倍加洁牙膏', createdAt: 0 },
    { id: 'seed_tx_e082', type: 'expense', category: 'prop', account: '', amount: 4.0, date: '', remark: '月亮灯', createdAt: 0 },
    { id: 'seed_tx_i082', type: 'income', category: 'sample', account: '', amount: 69.5, date: '2026-07-06', remark: '脑白金液体钙', createdAt: 0 },
    { id: 'seed_tx_e083', type: 'expense', category: 'ad', account: '', amount: 45.0, date: '', remark: '美国清清片投流', createdAt: 0 },
    { id: 'seed_tx_i083', type: 'income', category: 'sample', account: '', amount: 44.5, date: '2026-07-07', remark: '彩棠粉底液', createdAt: 0 },
    { id: 'seed_tx_e084', type: 'expense', category: 'prop', account: '', amount: 9.0, date: '', remark: '钥匙扣灯', createdAt: 0 },
    { id: 'seed_tx_i084', type: 'income', category: 'haitao', account: '', amount: 538.4, date: '2026-07-15', remark: '海淘', createdAt: 0 },
    { id: 'seed_tx_e085', type: 'expense', category: 'other_expense', account: '', amount: 6.0, date: '', remark: '剪映会员', createdAt: 0 },
    { id: 'seed_tx_i085', type: 'income', category: 'xingchuan', account: '', amount: 9.0, date: '2026-07-15', remark: '星图', createdAt: 0 },
    { id: 'seed_tx_e086', type: 'expense', category: 'ad', account: '', amount: 33.8, date: '', remark: '清清片投流', createdAt: 0 },
    { id: 'seed_tx_i086', type: 'income', category: 'withdraw', account: '', amount: 996.54, date: '2026-07-15', remark: '提现', createdAt: 0 },
    { id: 'seed_tx_e087', type: 'expense', category: 'other_expense', account: '', amount: 48.38, date: '', remark: '微信双开', createdAt: 0 },
    { id: 'seed_tx_e088', type: 'expense', category: 'other_expense', account: '', amount: 101.5, date: '', remark: '剪映会员', createdAt: 0 },
    { id: 'seed_tx_e089', type: 'expense', category: 'other_expense', account: '', amount: 32.2, date: '', remark: '520礼盒', createdAt: 0 },
    { id: 'seed_tx_e090', type: 'expense', category: 'other_expense', account: '', amount: 15.9, date: '', remark: '咖啡', createdAt: 0 },
    { id: 'seed_tx_e091', type: 'expense', category: 'prop', account: '', amount: 8.0, date: '', remark: '袖套', createdAt: 0 },
    { id: 'seed_tx_e092', type: 'expense', category: 'other_expense', account: '', amount: 8.8, date: '', remark: '蓝莓', createdAt: 0 },
    { id: 'seed_tx_e093', type: 'expense', category: 'other_expense', account: '', amount: 3.84, date: '', remark: '屁屁杯', createdAt: 0 },
    { id: 'seed_tx_e094', type: 'expense', category: 'other_expense', account: '', amount: 40.0, date: '', remark: '咖啡', createdAt: 0 },
    { id: 'seed_tx_e095', type: 'expense', category: 'ad', account: '', amount: 1005.41, date: '', remark: '5月投流', createdAt: 0 },
    { id: 'seed_tx_e096', type: 'expense', category: 'ad', account: '', amount: 352.14, date: '', remark: '6月分投流', createdAt: 0 },
    { id: 'seed_tx_e097', type: 'expense', category: 'other_expense', account: '', amount: 36.0, date: '', remark: 'icloud', createdAt: 0 },
    { id: 'seed_tx_e098', type: 'expense', category: 'ad', account: '', amount: 193.33, date: '', remark: '清清片大号投流', createdAt: 0 },
  ],
  savingsData: {
    investments: [],
    monthlyGoal: 6000,
    records: {
      '2026-01': { target: 204000, actual: 204100, details: { '支付宝1': 98500, '支付宝2': 3000, '博时': 12000, '同花顺': 25500, '华泰': 47300, '东方': 9800, '卡': 8000 } },
      '2026-02': { target: 210000, actual: 207290, details: { '支付宝1': 98600, '支付宝2': 2590, '博时': 12000, '同花顺': 25500, '华泰': 46700, '东方': 9000, '卡': 12900 } },
      '2026-03': { target: 216000, actual: 202650, details: { '支付宝1': 96800, '支付宝2': 2600, '博时': 11450, '同花顺': 24800, '华泰': 45000, '东方': 9000, '卡': 10000, '微信': 3000 } },
      '2026-04': { target: 222000, actual: 209240, details: { '支付宝1': 99700, '支付宝2': 3660, '博时': 11880, '同花顺': 24000, '华泰': 45700, '东方': 8300, '卡': 6000, '中信': 10000 } },
      '2026-05': { target: 228000, actual: 223100, details: { '支付宝1': 111400, '支付宝2': 1200, '博时': 12700, '同花顺': 24300, '华泰': 49500, '东方': 8000, '中信': 16000 } },
      '2026-06': { target: 234000, actual: 229400, details: { '支付宝1': 110600, '支付宝2': 3400, '博时': 12500, '同花顺': 22900, '华泰': 50000, '东方': 8000, '中信': 16000, '工行': 6000 } },
      '2026-07': { target: 240000, actual: 0, details: {} },
      '2026-08': { target: 246000, actual: 0, details: {} },
      '2026-09': { target: 252000, actual: 0, details: {} },
      '2026-10': { target: 258000, actual: 0, details: {} },
      '2026-11': { target: 264000, actual: 0, details: {} },
      '2026-12': { target: 270000, actual: 0, details: {} },
    }
  },
  orders: [],  // 独立出单台账：{ id, name(品名), date(出单日期), account(账号), qty(件数), commissionPct(佣金%), remark, sampleId, productId }
  publishRecords: [],  // 视频发布记录：{ id, sampleId, productId, accounts[], publishDate, createdAt }
  sensitiveWords: DEFAULT_SENSITIVE_WORDS,
  dramas: [],  // 追剧：{ id, name, year, cast, status(在追/已看完/弃剧), remark, createdAt }
  todos: [],  // 待办事项：{ id, title, done, due('YYYY-MM-DD' 可为空=无截止日), createdAt, updatedAt }
  adQueue: [],  // 待投流：{ id, sampleId, name, account, publishDate, status(未投流/已投流/暂停), note, createdAt, updatedAt }
  // 发布计划：{ id, name(发布产品), account(发布账号), qty(发布数量), planDate(发布时间 YYYY-MM-DD), note, createdAt, updatedAt }
  publishPlans: [],
  // 个人设置：发布提醒多少天没发才提醒（默认 7 天）
  settings: { publishReminderDays: 7 },
}

// 清理文案末尾 👍/ 标注（用户用于标记「用 / 出单」），转 used / hasOrder
;(function cleanCopyMarkers() {
  const stripMarker = (content) => {
    const m = (content || '').match(/[\s]*([✅👍])\s*$/)
    if (!m) return { content: content || '', hasOrder: false, used: false }
    const cleaned = (content || '').replace(/[\s]*[✅👍]\s*$/, '')
    const isOrder = m[1] === '👍'
    return { content: cleaned, hasOrder: isOrder, used: true }
  }
  for (const p of defaultData.products) {
    for (const c of p.copies) {
      const r = stripMarker(c.content)
      c.content = r.content
      if (r.hasOrder) c.hasOrder = true
      if (r.used) c.used = true
    }
  }
})()

// 收支迁移（作用于已导入数据）：从备注提取账号；自然堂洗面奶归样品收入；稿费归稿费收入
function migrateTransactions(txs) {
  if (!Array.isArray(txs)) return txs
  return txs.map((t) => {
    const nt = { ...t }
    if (!nt.account) {
      const r = nt.remark || ''
      if (r.includes('广东刘亦菲') || r.includes('刘亦菲')) nt.account = '广东刘亦菲'
      else if (r.includes('晚梨')) nt.account = '晚梨不吃梨'
      else if (r.includes('努力成为富婆') || r.includes('富婆')) nt.account = '努力成为富婆'
      else if (r.includes('小韩')) nt.account = '小韩'
    }
    const rm = nt.remark || ''
    if (rm.includes('自然堂洗面奶')) nt.category = 'sample'
    return nt
  })
}

// 合并洁比兔湿巾/湿厕纸为同一产品：用户曾分两条导入，按名称归一，避免重复显示
function consolidateJiebitudu(products) {
  const isJbt = (p) => p && /洁比兔/.test(p.name) && /(湿巾|湿厕纸)/.test(p.name)
  const out = []
  let merged = null
  let insertAt = -1  // 记录第一个洁比兔的位置，合并后放在原位
  for (let i = 0; i < products.length; i++) {
    const p = products[i]
    if (!isJbt(p)) { out.push(p); continue }
    if (insertAt < 0) insertAt = i  // 第一个洁比兔的位置
    if (!merged) {
      merged = { ...p, copies: [...(p.copies || [])] }  // 保留用户编辑的产品名
    } else {
      const seen = new Set(merged.copies.map((c) => (c.content || '').replace(/\s+/g, '')))
      for (const c of (p.copies || [])) {
        const key = (c.content || '').replace(/\s+/g, '')
        if (!seen.has(key)) { merged.copies.push(c); seen.add(key) }
      }
    }
  }
  if (merged) {
    if (insertAt >= 0 && insertAt < out.length) {
      out.splice(insertAt, 0, merged)  // 放到原洁比兔所在位置，保留用户排序
    } else {
      out.push(merged)
    }
  }
  return out
}
// 自愈：洁比兔湿巾/湿厕纸 产品若混入非洁比兔文案（如 DOBO噗噗片），过滤掉外来文案
function sanitizeJiebitudu(products) {
  const isJbt = (p) => p && /洁比兔/.test(p.name) && /(湿巾|湿厕纸)/.test(p.name)
  const foreign = (c) => /(DOBO|噗噗通|噗噗片)/.test(c.content || '')
  return products.map((p) => {
    if (!isJbt(p)) return p
    if ((p.copies || []).some((c) => foreign(c.content))) {
      return { ...p, copies: (p.copies || []).filter((c) => !foreign(c.content)) }
    }
    return p
  })
}

// 首次使用/数据损坏时返回种子数据（同样去重，避免种子内部重复）
// 日期归一：历史数据里有 2026/4/17、2026.4.17 等写法，直接喂给 <input type="date">
// 会报 “The specified value ... does not conform to the required format”（且 addDays 解析失败）
function normDate(v) {
  if (!v) return v || ''
  const s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (!m) return v
  const mm = Number(m[2]), dd = Number(m[3])
  if (!mm || !dd || mm > 12 || dd > 31) return v
  return `${m[1]}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

// 昨天（YYYY-MM-DD）：历史补录数据的兜底日期
function yesterdayStr() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// todayStr 由 ./utils/helpers 导入（本文件已 import，勿重复定义）

// 一次性：把所有「历史」（legacy:true）发布记录的日期统一改到昨天。
// 历史补录记录原本沿用样品的最后发布/截止/收货日期（多在过去甚至为空落到今天），
// 混在今天的新记录里既看不出是历史，也把「今天」的统计口径搅乱。
// 统一落到昨天后：今天=当天新记的，昨天=历史补录的，发布记录列表可直接用「昨天」筛出全部历史。
function backfillLegacyPublishDate(records) {
  let done = false
  try { done = localStorage.getItem('mig_legacy_pub_date_v1') === '1' } catch (e) {}
  if (done) return records
  try { localStorage.setItem('mig_legacy_pub_date_v1', '1') } catch (e) {}
  if (!Array.isArray(records)) return records
  const y = yesterdayStr()
  return records.map((r) => (r && r.legacy && r.publishDate !== y ? { ...r, publishDate: y } : r))
}

// 一次性回滚：上一次把 legacy 记录统一改成「昨天」后，所有补录记录挤在同一天，
// 失去了各自的日期。此处按样品的 截止时间 → 收货时间 把日期还原回去
// （补录时优先用的 lastPublishAt 已被那次改动覆盖，只能用这两个最贴近的来源还原）。
function restoreLegacyPublishDate(records, samples) {
  let done = false
  try { done = localStorage.getItem('mig_legacy_pub_date_restore_v1') === '1' } catch (e) {}
  if (done) return records
  try { localStorage.setItem('mig_legacy_pub_date_restore_v1', '1') } catch (e) {}
  if (!Array.isArray(records) || !Array.isArray(samples)) return records
  const map = Object.fromEntries(samples.filter((s) => s && s.id).map((s) => [s.id, s]))
  return records.map((r) => {
    if (!r || !r.legacy) return r
    const s = map[r.sampleId]
    if (!s) return r
    const d = normDate(s.deadline) || normDate(s.receiveDate)
    return d ? { ...r, publishDate: d } : r
  })
}

// 文案「标题」功能已废弃：不再生成、不再写入，历史数据里的 title 字段也一并清掉。
// 每次加载 / 每次同步落库都过一遍（无 title 时原样返回，不产生新对象），
// 这样即使另一台未更新的设备把带 title 的旧文案同步回来，也不会在本地留存。
function stripCopyTitles(products) {
  if (!Array.isArray(products)) return products
  return products.map((p) => {
    if (!p || !Array.isArray(p.copies)) return p
    if (!p.copies.some((c) => c && 'title' in c)) return p
    return {
      ...p,
      copies: p.copies.map((c) => {
        if (!c || !('title' in c)) return c
        const { title, ...rest } = c
        return rest
      }),
    }
  })
}

function normalizeDates(d) {
  if (!d) return d
  const norm = (v) => String(v || '').replace(/\s+/g, '')
  // 一次性：把发布计划/出单/待投流里的名字对齐到当前样品名
  const idToName = new Map()
  const nameToSample = new Map()
  for (const s of (d.samples || [])) {
    if (s?.id) idToName.set(s.id, s.name || '')
    if (s?.name) nameToSample.set(norm(s.name), s.name || '')
  }
  const fixName = (rec) => {
    if (!rec) return rec
    if (rec.sampleId && idToName.has(rec.sampleId)) {
      const live = idToName.get(rec.sampleId)
      if (live && rec.name !== live) return { ...rec, name: live }
    }
    return rec
  }
  return {
    ...d,
    samples: (d.samples || []).map((s) => (s ? { ...s, receiveDate: normDate(s.receiveDate), deadline: normDate(s.deadline) } : s)),
    orders: (d.orders || []).map((o) => fixName(o ? { ...o, date: normDate(o.date) } : o)),
    publishRecords: (d.publishRecords || []).map((r) => (r ? { ...r, publishDate: normDate(r.publishDate) } : r)),
    transactions: (d.transactions || []).map((t) => (t ? { ...t, date: normDate(t.date) } : t)),
    todos: (d.todos || []).map((t) => (t ? { ...t, due: normDate(t.due) } : t)),
    adQueue: (d.adQueue || []).map((a) => fixName(a ? { ...a, publishDate: normDate(a.publishDate) } : a)),
    publishPlans: (d.publishPlans || []).map((p) => fixName(p ? { ...p, planDate: normDate(p.planDate) } : p)),
  }
}

// 一次性对齐账号名：旧名/旧代号（广东刘亦菲/晚梨不吃梨/努力成为富婆/大号…）→ 新名。
// localStorage 历史数据与内置 demo 都过一遍；「视频号」是旧渠道代号，原样保留兜底展示。
// 归一账号列表：旧名映射到新名，剔除历史旧代号「视频号」
const cleanAccountList = (arr) =>
  (Array.isArray(arr) ? arr : [])
    .map(mapAccount)
    .filter((x) => x && !isLegacyAccount(x))

// 计数明细按账号归一键（旧名 → 新名）；同账号重复取较大值、日期取较晚；旧代号键直接丢弃
function remapCountMap(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  const out = {}
  for (const [k, c] of Object.entries(v)) {
    const nk = mapAccount(k)
    if (!nk || isLegacyAccount(nk)) continue
    const cur = out[nk]
    if (!cur) out[nk] = { ...(c || {}) }
    else out[nk] = {
      publishCount: Math.max(Number(cur.publishCount) || 0, Number(c?.publishCount) || 0),
      orderCount: Math.max(Number(cur.orderCount) || 0, Number(c?.orderCount) || 0),
      lastPublishAt: String(c?.lastPublishAt || '') > String(cur.lastPublishAt || '') ? c.lastPublishAt : cur.lastPublishAt,
    }
  }
  return out
}

// 执行状态按账号归一键；同账号状态按流程优先级取更靠后的；旧代号键直接丢弃
function remapStatusMap(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  const PRIORITY = { abandoned: 4, published: 3, shot: 2, arrived: 1, un_arrived: 0 }
  const out = {}
  for (const [k, val] of Object.entries(v)) {
    const nk = mapAccount(k)
    if (!nk || isLegacyAccount(nk)) continue
    const cur = out[nk]
    if (cur == null) out[nk] = val
    else if ((PRIORITY[val] ?? -1) > (PRIORITY[cur] ?? -1)) out[nk] = val
  }
  return out
}

// 布尔/计数标记按账号归一键；布尔取「或」，数字取较大值；旧代号键直接丢弃
function remapFlagMap(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v
  const out = {}
  for (const [k, val] of Object.entries(v)) {
    const nk = mapAccount(k)
    if (!nk || isLegacyAccount(nk)) continue
    if (typeof val === 'number') out[nk] = Math.max(Number(out[nk] || 0), Number(val) || 0)
    else out[nk] = !!out[nk] || !!val
  }
  return out
}

function renameAccounts(d) {
  const cleanSingle = (a) => {
    const n = mapAccount(a)
    return n && !isLegacyAccount(n) ? n : ''
  }
  const fixSample = (s) => {
    if (!s) return s
    const out = { ...s, account: cleanSingle(s.account) }
    out.accounts = cleanAccountList(s.accounts)
    if (s.countsByAccount) out.countsByAccount = remapCountMap(s.countsByAccount)
    if (s.execByAccount) out.execByAccount = remapStatusMap(s.execByAccount)
    if (s.suggestAbandonedByAccount) out.suggestAbandonedByAccount = remapFlagMap(s.suggestAbandonedByAccount)
    if (s.suggestDismissCount) out.suggestDismissCount = remapFlagMap(s.suggestDismissCount)
    if (s.abandonDismissedByAccount) out.abandonDismissedByAccount = remapFlagMap(s.abandonDismissedByAccount)
    if (s.autoAbandonedByAccount) out.autoAbandonedByAccount = remapFlagMap(s.autoAbandonedByAccount)
    if (s.accountReminderDays) out.accountReminderDays = remapFlagMap(s.accountReminderDays)
    if (Array.isArray(s.publishHistory)) {
      out.publishHistory = s.publishHistory.map((h) => h && Array.isArray(h.accounts)
        ? { ...h, accounts: cleanAccountList(h.accounts) } : h)
    }
    return out
  }
  const fixRec = (r) => {
    if (!r) return r
    const out = { ...r, account: cleanSingle(r.account) }
    out.accounts = cleanAccountList(r.accounts)
    return out
  }
  return {
    ...d,
    samples: (d.samples || []).map(fixSample),
    orders: (d.orders || []).map(fixRec),
    publishRecords: (d.publishRecords || []).map(fixRec),
    publishPlans: (d.publishPlans || []).map(fixRec),
    transactions: (d.transactions || []).map((t) => (t ? { ...t, account: cleanSingle(t.account) } : t)),
    adQueue: (d.adQueue || []).map(fixRec),
  }
}

function dedupedDefaultData() {
  return renameAccounts(normalizeDates({
    ...defaultData,
    products: (defaultData.products || []).map((p) =>
      Array.isArray(p.copies) ? { ...p, copies: dedupeCopies(p.copies) } : p
    ),
  }))
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(VERSION_KEY, CURRENT_VERSION)
      return dedupedDefaultData()
    }
    let old
    try {
      old = JSON.parse(raw)
    } catch (e) {
      localStorage.setItem(VERSION_KEY, CURRENT_VERSION)
      return dedupedDefaultData()
    }
    if (!old || !Array.isArray(old.products)) {
      localStorage.setItem(VERSION_KEY, CURRENT_VERSION)
      return dedupedDefaultData()
    }
    // 非破坏性加载：完整保留用户已有的产品与全部文案、样品、收支；
    // 版本变更时仅刷新「卡审词库」为最新默认，并补充缺失的示例产品
    // 以用户保存的顺序为主：用 old.products 的顺序重建，种子仅用于刷新名称/品牌/分类/文案，并补齐缺失的新产品
    const presetById = new Map(defaultData.products.map((pr) => [pr.id, pr]))
    const products = []
    const seenIds = new Set()
    for (const user of old.products) {
      if (!user || !user.id) continue
      seenIds.add(user.id)
      const preset = presetById.get(user.id)
      if (preset) {
        const seedCopies = preset.copies || []
        const userCopies = user.copies || []
        // 以用户数据为准：种子仅用于补齐缺失字段（topics/style 等），
        // 不再按索引对齐并把多出的种子条目追加进来——那会在每次加载时
        // 注入与用户已有文案内容相同的副本，是文案重复的根因。
        const filledCopies = userCopies
          .map((uc, i) => {
            if (!uc) return uc
            const sc = seedCopies[i]
            if (!sc) return uc
            return {
              ...uc,
              id: uc.id || sc.id,
              content: uc.content || sc.content,
              topics: (uc.topics && uc.topics.length) ? uc.topics : sc.topics,
              style: uc.style || sc.style,
              usedDate: uc.usedDate || sc.usedDate,
            }
          })
          .filter(Boolean)
        products.push({
          ...user,
          // 保留用户已编辑的 name/brand/category，不再被种子数据覆盖
          name: user.name || preset.name,
          brand: user.brand || preset.brand,
          category: user.category || preset.category,
          copies: filledCopies,
        })
      } else {
        products.push(user)
      }
    }
    // 种子中有、但用户尚未拥有的新产品，追加到末尾
    for (const preset of defaultData.products) {
      if (!seenIds.has(preset.id)) products.push(preset)
    }
    let productsFinal = products  // 不再因版本升级刷新标题，用户手动编辑的标题永久保留

    // v14 迁移：用户指定的清清片爆单文案——缺失则新增并标记 hasOrder
    if (savedVersion() === '13') {  // 仅 v13→v14 执行一次，后续版本升级不再重复
      const BOMB_COPIES = [
        { label: '清清片离谱/穷爆', pattern: /离谱|没钱吃|穷爆/, content: '清清片你别太离谱\n我别以为我没钱吃了\n真的穷爆了!!!' },
        { label: '清清片断货/降价', pattern: /断货|白费|成分.*降价|努力.*白费/, content: '你一句是不是断货了?!\n就知道道的努力方有白费\n全金的成分\n你看看现在才降价啊' },
        { label: '清清片回购', pattern: /永远可以相信|赢回来|薅回来/, content: '你永远可以相信\n大馋丫头们的选品能力\n只要它不停产我就一直回购\n马上夏天了\n我要把之前输的都赢回来‼️' },
      ]
      productsFinal = productsFinal.map((p) => {
        if (!p || p.name !== '百草园清清片') return p
        if (!Array.isArray(p.copies)) return p
        const copies = p.copies.map((c) => {
          if (!c || !c.content || c.hasOrder) return c
          const hit = BOMB_COPIES.find((b) => b.pattern.test(c.content))
          if (!hit) return c
          console.log('[migrate] 标记爆单:', hit.label, c.content.slice(0, 30))
          return { ...c, hasOrder: true }
        })
        BOMB_COPIES.forEach((b) => {
          if (copies.some((c) => c.content && b.pattern.test(c.content))) return
          console.log('[migrate] 新增爆单:', b.label)
          copies.push({
            id: 'mig_bomb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            content: b.content,
            topics: [], style: '', used: false, usedDate: null, hasOrder: true, createdAt: Date.now(),
          })
        })
        return { ...p, copies }
      })
    }
    // 逐个保护，单个处理失败不影响其他数据
    try { productsFinal = consolidateJiebitudu(productsFinal) } catch(e) { console.warn('[loadData] consolidateJiebitudu失败:', e) }
    try { productsFinal = sanitizeJiebitudu(productsFinal) } catch(e) { console.warn('[loadData] sanitizeJiebitudu失败:', e) }
    // 修复重复的文案 ID：历史导入若产生相同 ID，点击时会出现"标记到别的文案"的 bug
    try {
      productsFinal = productsFinal.map((p) => {
        const seen = new Set()
        return {
          ...p,
          updatedAt: p.updatedAt || p.createdAt || Date.now(),
          copies: (p.copies || []).map((c) => {
            let id = c.id || uid()
            while (seen.has(id)) id = uid()  // 发现重复就重新生成，保证唯一
            seen.add(id)
            return { ...c, id, updatedAt: c.updatedAt || c.createdAt || Date.now() }
          }),
        }
      })
    } catch(e) { console.warn('[loadData] 修复文案ID失败:', e) }
    // 自愈：按内容去重文案（同一产品下内容相同的条目合并为一条，保留用过/出单状态）
    try { productsFinal = dedupeProducts(productsFinal) } catch(e) { console.warn('[loadData] 文案去重失败:', e) }
    // 文案标题已废弃：清掉历史数据里的 title 字段（每次加载都过一遍，避免同步把旧 title 带回来）
    productsFinal = stripCopyTitles(productsFinal)
    // v25 迁移：把种子文案中新增的、用户还没有的文案补进去（按内容去重）
    try {
      if (savedVersion() === '24') {
        const presetMap = new Map(defaultData.products.map((p) => [p.id, p]))
        for (const prod of productsFinal) {
          const preset = presetMap.get(prod.id)
          if (!preset || !Array.isArray(preset.copies)) continue
          const existingContents = new Set((prod.copies || []).map((c) => (c.content || '').trim()))
          const toAdd = preset.copies.filter((sc) => {
            const t = (sc.content || '').trim()
            return t && !existingContents.has(t)
          })
          if (toAdd.length) {
            prod.copies = [...(prod.copies || []), ...toAdd]
            console.log('[v25迁移] 为产品', prod.name, '补充了', toAdd.length, '条新文案')
          }
        }
      }
    } catch(e) { console.warn('[v25迁移] 补充种子文案失败:', e) }
    // v26：彻底删除 DOBO噗噗片（从内存和localStorage中物理移除）
    try {
      const before = productsFinal.length
      productsFinal = productsFinal.filter((p) => p.id !== 'p_dobo')
      if (productsFinal.length !== before) {
        console.log('[v26] 彻底删除 DOBO噗噗片')
        // 同时写回localStorage，确保下次加载也不存在
        if (Array.isArray(old.products)) {
          old.products = old.products.filter((p) => p && p.id !== 'p_dobo')
          localStorage.setItem(STORAGE_KEY, JSON.stringify(old))
        }
      }
    } catch(e) { console.warn('[v26] 删除DOBO失败:', e) }
    // v27：同步湿轻饮文案修改（十一改秋天、删除重复第19条）
    try {
      for (const prod of productsFinal) {
        if (prod.id !== 'p_shiqin' || !Array.isArray(prod.copies)) continue
        let changed = false
        // 1) "十一原相机自由" 改成 "秋天原相机自由"
        for (const c of prod.copies) {
          if (c.content && c.content.includes('想到十一原相机自由')) {
            c.content = c.content.replace('想到十一原相机自由', '想到秋天原相机自由')
            changed = true
          }
        }
        // 2) 删除重复的那条（含"想到十一👗自由"）
        const before = prod.copies.length
        prod.copies = prod.copies.filter((c) => !(c.content && c.content.includes('想到十一👗自由')))
        if (prod.copies.length !== before) changed = true
        if (changed) console.log('[v27] 同步湿轻饮文案修改')
      }
    } catch(e) { console.warn('[v27] 同步湿轻饮失败:', e) }
    // v28：湿轻浴文案格式修正（替换为逐条短钩子）
    // 加版本门：以前没有门，每次打开都重跑一遍，把整个产品的文案替换掉，
    // 还会给每条重新生成随机 id —— 数据每次都在变，于是每次打开都要重新同步/上传，
    // 云端还会不断累积重复记录。迁移只该在从旧版本升级时跑一次。
    try {
      if (Number(savedVersion() || 0) < 28) {
        for (const prod of productsFinal) {
          if (prod.id !== 'p_shiqinyu') continue
          const preset = defaultData.products.find((p) => p.id === 'p_shiqinyu')
          if (preset && Array.isArray(preset.copies)) {
            // 保留 preset 里稳定的 id，别再改成 undefined（下游会重新随机生成）
            prod.copies = preset.copies.map((c) => ({ ...c, id: c.id || uid() }))
            console.log('[v28] 替换湿轻浴文案', prod.copies.length, '条')
          }
        }
      }
    } catch(e) { console.warn('[v28] 替换湿轻浴失败:', e) }
    // v29：写入湿轻浴直播素材文案（同样加版本门，只跑一次）
    try {
      if (Number(savedVersion() || 0) < 29) {
        for (const prod of productsFinal) {
          if (prod.id !== 'p_shiqinyu') continue
          const preset = defaultData.products.find((p) => p.id === 'p_shiqinyu')
          if (preset && Array.isArray(preset.copies)) {
            prod.copies = preset.copies.map((c) => ({ ...c, id: c.id || uid() }))
            console.log('[v29] 写入湿轻浴文案', prod.copies.length, '条')
          }
        }
      }
    } catch(e) { console.warn('[v29] 写入湿轻浴失败:', e) }
    // 样品、攒钱等数据在下方通过合并逻辑保留用户数据，不再因版本升级写入种子默认值
    // savingsData 合并逻辑在下方统一处理：种子目标 + 用户实际数据叠加，不清除用户数据
    localStorage.setItem(VERSION_KEY, CURRENT_VERSION)
    const loadedSamples = (old.samples || []).map((s) => migrateSample({ ...s, account: mapAccount(s.account) }))
    const loadedPublishRecordsRaw = loadPublishRecords(old)
    // 历史去重：同一 id 的重复发布记录只保留一条（绝不整批清空，避免误删用户真实数据）
    const seenRec = new Set()
    const loadedPublishRecords = (loadedPublishRecordsRaw || []).filter((r) => {
      if (!r || !r.id) return true
      if (seenRec.has(r.id)) return false
      seenRec.add(r.id)
      return true
    })
    // 一次性订正：改名（洁比兔湿厕纸→洁比兔湿巾，产品库去空格）+ 同名产品合并。
    // 须在样品同名合并之前执行：先把名称统一，再做按名称的分组合并。
    const renamed = renameJiebiWipe(loadedSamples, productsFinal)
    const prodMerged = mergeDuplicateProducts(renamed.products, renamed.samples, Array.isArray(old.orders) ? old.orders : [])
    productsFinal = prodMerged.products
    // 样品归属多账号 → 不再拆分，合并为一条实体（物流共享、执行状态按账号独立）。
    // 历史按账号拆分的同产品样品在此一次性合并回去（先写备份，再合并并重定向记录）。
    const migrated = migrateSamples(
      prodMerged.samples,
      loadedPublishRecords,
      prodMerged.orders,
    )
    // 一次性清理：旧键 daily_publish_plan_v1 里的记录（幽灵数据）即使已被之前版本写入主存储，
    // 也在此按 id 彻底剔除，避免「删了还在」的残留。仅本次加载的旧键有效时执行一次。
    const cleanedPublish = legacyPublishIds
      ? migrated.publishRecords.filter((r) => !legacyPublishIds.has(r.id))
      : migrated.publishRecords
    // 一次性补录：老数据的「已发布」只是个开关（无记录、无条数），迁移后会掉回「已拍未发」
    const legacyFixed = restoreLegacyPublishDate(
      backfillLegacyPublishDate(backfillLegacyPublishRecords(migrated.samples, cleanedPublish)),
      migrated.samples,
    )
    // 一次性订正：补录记录(legacy)日期统一到 2026-09-01（须在 restore 之后，覆盖其按截止日还原的未来日期）
    const unified = unifyLegacyPublishDate(legacyFixed)
    const aggregated = aggregatePublish(backfillOrderLastAt(migrated.samples, migrated.orders), unified)
    // 一次性补齐：「新增发布记录→自动置为已发布」这条规则上线前记的历史发布记录不会回溯，
    // 导致部分已发过视频的样品仍停在「已拍摄」。此处启动时扫一遍补正，仅执行一次。
    const backfilled = backfillPublishedStatus(aggregated)
    const categorized = backfillSampleCategories(backfilled, productsFinal) // 空分类样品按产品名回填
    // 发布计划补 sampleId（一次性，每次加载都过）：老计划只存了产品名，样品改名后
    // 提醒中心「已建计划」会对不上。这里按「归一化名称 + 账号」回填，找不到就留空
    // （留空的仍按名称匹配，不影响老数据）。
    const planNameAcc = new Map()
    for (const s of categorized || []) {
      const n = String((s && s.name) || '').replace(/\s+/g, '')
      if (!n) continue
      for (const a of getAccounts(s)) {
        const k = `${n}|${a}`
        if (!planNameAcc.has(k)) planNameAcc.set(k, s.id)
      }
    }
    const plansWithId = (Array.isArray(old.publishPlans) ? old.publishPlans : []).map((p) => {
      if (!p || p.sampleId) return p
      const k = `${String(p.name || '').replace(/\s+/g, '')}|${p.account || ''}`
      const sid = planNameAcc.get(k)
      return sid ? { ...p, sampleId: sid } : p
    })
    // 去掉**完全重复**的计划（同产品+账号+日期+数量）：双击「保存」或重复同步会产生
    // 一模一样的两条，列表和「已建计划」悬停里看着就重复了。只删完全相同的，保留更早那条
    const seenPlan = new Set()
    const plansDedup = []
    for (const p of plansWithId) {
      if (!p) continue
      const k = `${String(p.name || '').replace(/\s+/g, '')}|${p.account || ''}|${p.planDate || ''}|${Number(p.qty) || 1}`
      if (seenPlan.has(k)) continue
      seenPlan.add(k)
      plansDedup.push(p)
    }
    return renameAccounts(normalizeDates({
      products: (productsFinal || []).map((p) => ({ ...p, name: squashName(p.name), groupId: '' })),
      samples: (categorized || []).map((s) => ({ ...s, name: squashName(s.name) })),
      orders: migrated.orders,  // 独立出单台账
      publishRecords: unified,
      transactions: migrateTransactions((Array.isArray(old.transactions) && old.transactions.length ? old.transactions : (defaultData.transactions || [])).map((t) => ({ ...t, account: mapAccount(t.account) }))),
      savingsData: (() => {
        let sd = old.savingsData ? { ...defaultData.savingsData, ...old.savingsData, records: { ...defaultData.savingsData.records, ...old.savingsData.records } } : defaultData.savingsData
        // 独立 key 回退：主数据无投资记录时尝试从独立 localStorage key 恢复
        if (!sd.investments || sd.investments.length === 0) {
          try {
            const invRaw = localStorage.getItem('blogger_investments_v1')
            if (invRaw) { const inv = JSON.parse(invRaw); if (Array.isArray(inv) && inv.length) { sd = { ...sd, investments: inv } } }
          } catch(e) {}
        }
        return sd
      })(),
      sensitiveWords: old.sensitiveWords || DEFAULT_SENSITIVE_WORDS,  // 版本升级不再替换用户自定义词库
      dramas: Array.isArray(old.dramas) ? old.dramas : [],
      todos: Array.isArray(old.todos) ? old.todos : [],
      // ⚠️ 这里的返回对象是**白名单式重建**：没列出来的字段会在每次加载时被丢掉，
      // 随后 useEffect 又把「缺字段的 data」写回 localStorage → 数据永久消失。
      // 待投流（adQueue）就是这样丢的（用户反馈「刚加的怎么不见了」）。
      // 待投流也按合并后的 idMap 重定向：同名样品合并后，挂在被删那条上的待投流跟着保留的实体走
      adQueue: (Array.isArray(old.adQueue) ? old.adQueue : []).map((a) => (
        a && a.sampleId && migrated.idMap[a.sampleId] ? { ...a, sampleId: migrated.idMap[a.sampleId] } : a
      )),
      publishPlans: plansDedup,
    }))
  } catch (e) {
    console.warn('[loadData] 加载数据异常，使用默认值:', e)
    return dedupedDefaultData()
  }
}

// 读取已保存的版本号（loadData 内部使用，避免重复读
function savedVersion() {
  try {
    return localStorage.getItem(VERSION_KEY)
  } catch (e) {
    return null
  }
}


function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

// ── 话题正文改写（模块级，纯函数）────────────────────────────
// 背景：话题管理器是「话题的唯一权威」，但文案正文里往往还带着 #话题 标记
// （用户直接复制文案发抖音）。以前只在「话题管理器」里改名，正文里的旧话题
// 纹丝不动 → 用户反馈「修改话题保存了没生效」（复制出来还是旧话题）。
// 这里提供：把正文里的某个话题标记改名 / 删除。
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// 话题标记 = # + 名字，后面不能再跟文字（否则 #维特健灵 会误伤 #维特健灵官方）
const topicTokenRe = (bare) =>
  new RegExp(`#${escapeRe(bare)}(?![0-9A-Za-z\\u4e00-\\u9fa5])`, 'g')

// 正文改名：#话题A → #话题B（#话题A# 形式会变成 #话题B#）
// 正文删除：#话题A 抹掉；若整行只剩它，删完不留下空行
export function rewriteTopicInText(text, oldBare, newBare) {
  if (!text || !oldBare) return text
  const out = String(text).replace(topicTokenRe(oldBare), newBare ? '#' + newBare : '')
  if (out === text) return text
  if (!newBare) {
    const lines = out.split('\n')
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
    return lines.join('\n')
  }
  return out
}

// ɰƷ published/orderCount/promoted/adCostǨƵ°棨status
// 已发布状态拆为「published_paid 出单 / published_free 未出单」后，旧 published 全部视为未出单
function migrateSample(s) {
  if (!s) return s
  let status
  const st = s.status
  // 旧 6 态 → 新 5 态（未到货 / 已到货未拍摄 / 已拍摄未发布 / 已发布 / 放弃）
  if (st === 'published' || st === 'published_free' || st === 'published_paid' || st === 'hit') {
    status = 'published'
  } else if (st === 'shot') {
    status = 'shot'
  } else if (st === 'abandoned') {
    status = 'abandoned'
  } else if (st === 'unpublished') {
    // 旧「未发布」按到货情况拆成未到货 / 已到货未拍摄
    status = s.isArrived ? 'arrived' : 'un_arrived'
  } else if (st) {
    status = st // 已是新 key，原样保留
  } else {
    status = s.isArrived ? 'arrived' : 'un_arrived'
  }
  const { published: _p, promoted: _pr, adCost: _a, status: _old, isShot: _is, ...rest } = s
  return {
    ...rest,
    status,
    productId: rest.productId || '',
    publishHistory: Array.isArray(rest.publishHistory) ? rest.publishHistory : [],
    lastPublishAt: rest.lastPublishAt || '',
    publishCount: Number(rest.publishCount) || 0,
    orderCount: Number(rest.orderCount) || 0,
  }
}


// 视频发布记录迁移：兼容旧 daily_publish_plan_v1（{ date: [ {id,account,sampleId,productName,createdAt} ] } ）
// 注意：旧键只消费一次，读完即删除，否则每次启动都会把里面的历史记录重新注入列表，
// 导致「删除后下次还在」的 bug。合并时按 id 去重，避免与已 persisted 的主存储记录重复。
// legacyPublishIds：本次加载从旧键读到的全部 id，供 loadData 做一次性的「幽灵记录」清理。
let legacyPublishIds = null
function loadPublishRecords(old) {
  let records = Array.isArray(old && old.publishRecords) ? old.publishRecords : []
  legacyPublishIds = null
  try {
    const raw = localStorage.getItem('daily_publish_plan_v1')
    if (raw) {
      const oldMap = JSON.parse(raw)
      const ids = new Set()
      const existingIds = new Set(records.map((r) => r.id))
      for (const date of Object.keys(oldMap)) {
        for (const r of (oldMap[date] || [])) {
          const id = r.id || uid()
          ids.add(id)
          if (existingIds.has(id)) continue // 主存储已有同 id 记录，避免重复
          records = records.concat({
            id,
            sampleId: r.sampleId || '',
            productId: '',
            accounts: r.account ? [r.account] : [],
            publishDate: r.publishDate || date,
            createdAt: r.createdAt || Date.now(),
          })
          existingIds.add(id)
        }
      }
      // 一次性消费旧数据键：删除后不再重复注入（这是「删了还在」的根因修复）
      legacyPublishIds = ids
      localStorage.removeItem('daily_publish_plan_v1')
    }
  } catch (e) {}
  return records
}

// 样品归属多账号 → 合并为一条实体（物流共享、执行状态按账号独立）。
// 历史版本曾把多账号样品拆成多条，这里合并回去（先写备份，再合并，
// 并把发布/出单记录的 sampleId 重定向到保留的实体 id），之后数据即为合并后的形态。
// ⚠️ 现在**每次加载都跑**（幂等）：v4 之后用户仍可能重复创建同名样品、或同步带进来重复项，
//    用户要求「重复创建的话删掉一条」——保留一条实体，其余合并掉，记录/出单/待投流全部重定向。
//    合并后数据里同名只剩一条，重复执行不会再有变化。
function migrateSamples(samples, publishRecords, orders) {
  // v1：按「名称 + productId」合并（历史按账号拆分的样品）
  // v2：改按「名称」合并（历史数据 productId 常为空/不一致，v1 会漏合并）
  // v3：名称判等加归一化（去空格/全角/零宽/大小写），修「洁比兔 湿巾 vs 洁比兔湿巾」这类漏合并
  // v4：修 v3 的计数丢失缺陷（读顶层 publishCount 覆盖了 countsByAccount 明细，发布次数会变少）；
  //     并增加孤儿记录回收。升版本号是为了让已经跑过 v3 的设备重新合并一次修正数值。
  let marker = '0'
  try { marker = localStorage.getItem('mig_merge_accounts_v4') || '0' } catch (e) {}
  // 首次跑（或从没跑过）才写备份：合并后数据已是干净形态，重复覆盖备份会把还原点冲掉
  if (marker !== '1') {
    try {
      localStorage.setItem('mig_merge_accounts_backup_v4', JSON.stringify({
        samples, publishRecords, orders, at: Date.now(),
      }))
    } catch (e) {}
  }
  const { merged, idMap } = mergeSplitSamples(samples || [])
  const newRecords = (publishRecords || []).map((r) => (idMap[r.sampleId] ? { ...r, sampleId: idMap[r.sampleId] } : r))
  const newOrders = (orders || []).map((o) => (idMap[o.sampleId] ? { ...o, sampleId: idMap[o.sampleId] } : o))
  // 孤儿记录回收：样品被删除时其发布记录/出单没跟着清，sampleId 指向了不存在的样品，
  // 这些记录在列表里查不到样品名（显示为空）也会让统计对不上。按「名称」重新挂回同类样品。
  const reclaimed = reclaimOrphanRecords(merged, newRecords, newOrders)
  try { localStorage.setItem('mig_merge_accounts_v4', '1') } catch (e) {}
  return {
    samples: merged.map(normalizeSample),
    publishRecords: reclaimed.publishRecords,
    orders: reclaimed.orders,
    idMap,
  }
}

// 孤儿记录处理：把 sampleId 已不在样品库里的记录清理掉。
//   发布记录：没有独立的样品名字段，离开样品就毫无意义 → 直接删除（用户已确认）。
//   出单台账：有独立 name 字段（样品名快照），是真实收入记录 → 只清掉悬空的 sampleId，
//             记录本身保留在台账里（删收入会影响收支统计，且删除后仍可见可查）。
// 能按名称缓存回收的（sampleId 曾指向后来被合并/重建的同名样品）优先回收而不是删。
function reclaimOrphanRecords(samples, publishRecords, orders) {
  const alive = new Set((samples || []).map((s) => s.id))
  const nameToId = new Map()   // 归一化名称 → 样品 id（重复则取第一个，与合并口径一致）
  for (const s of (samples || [])) {
    const k = normSampleNameKey(s.name)
    if (k && !nameToId.has(k)) nameToId.set(k, s.id)
  }
  // 孤立 id 反查名称：优先查「已删除样品」的历史名称缓存，查不到则放弃
  let legacyNames = {}
  try { legacyNames = JSON.parse(localStorage.getItem('sample_name_cache_v1') || '{}') || {} } catch (e) {}
  const resolveRec = (rec) => {
    const sid = rec.sampleId
    if (!sid || alive.has(sid)) return rec          // 无关联 或 样品健在 → 不动
    const cachedName = legacyNames[sid]
    if (cachedName) {
      const target = nameToId.get(normSampleNameKey(cachedName))
      if (target) return { ...rec, sampleId: target }
    }
    return null                                      // 无法归属 → 删除
  }
  const resolveOrd = (o) => {
    const sid = o.sampleId
    if (!sid || alive.has(sid)) return o             // 无关联 或 样品健在 → 不动
    const cachedName = legacyNames[sid]
    if (cachedName) {
      const target = nameToId.get(normSampleNameKey(cachedName))
      if (target) return { ...o, sampleId: target }
    }
    return { ...o, sampleId: '' }                    // 无法归属 → 只清关联，保留收入记录
  }
  return {
    publishRecords: (publishRecords || []).map(resolveRec).filter(Boolean),
    orders: (orders || []).map(resolveOrd),
  }
}

// 改名：样品「洁比兔湿厕纸」→「洁比兔湿巾」，与产品库统一（用户指定，中间不带空格）。
// 产品库「洁比兔 湿巾」的空格也一并去掉，两边命名完全一致。判等走归一化，可覆盖空格变体。
// 幂等：每次启动都执行（不再靠标记只跑一次）。原因：改名迁移上线后出现过「标记已写、
// 改名未落盘」的时序死角（旧缓存 JS 先跑完旧流程 + 新 JS 启动时标记拦截了订正），
// 幂等执行可保证无论设备此前处于什么状态，只要跑上新代码名称必定被纠正。
function renameJiebiWipe(samples, products) {
  const SAMPLE_FROM = normSampleNameKey('洁比兔湿厕纸')
  const WIPES = normSampleNameKey('洁比兔湿巾')
  let changed = false
  const nextSamples = (samples || []).map((s) => {
    if (s && normSampleNameKey(s.name) === SAMPLE_FROM) { changed = true; return { ...s, name: '洁比兔湿巾' } }
    return s
  })
  const nextProducts = (products || []).map((p) => {
    // brand 必须一并清空：首页文案库的产品标题是「brand + name」拼接显示
    // （HomePage.displayTitle：先切掉 name 里的品牌前缀再拼 brand + 空格 + 余部），
    // 只改 name 不清 brand 的话，显示永远是「洁比兔 湿巾」，空格去不掉。
    if (p && normSampleNameKey(p.name) === WIPES) { changed = true; return { ...p, name: '洁比兔湿巾', brand: '' } }
    return p
  })
  if (changed) { try { localStorage.setItem('mig_rename_jiebi_v1', '1') } catch (e) {} }
  return { samples: nextSamples, products: nextProducts }
}

// 一次性合并同名产品：历史上重复建过同名产品（如两条「褪黑素」，一条种子一条自建），
// 文案分散在两处不好维护。按归一化名称分组，组内合并为一条：
//   保留 id 带 p_ 前缀的（种子）优先，否则组内第一条；brand/category 取非空值；
//   文案合并后按内容去重（dedupeCopies）；样品/出单的 productId 重定向到保留的产品。
function mergeDuplicateProducts(products, samples, orders) {
  let done = false
  try { done = localStorage.getItem('mig_merge_dup_products_v1') === '1' } catch (e) {}
  if (done) return { products, samples, orders }
  const groups = new Map()
  for (const p of (products || [])) {
    const k = normSampleNameKey(p && p.name)
    if (!k) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(p)
  }
  const idMap = {}
  let mergedAny = false
  const out = []
  for (const [, items] of groups) {
    if (items.length === 1) { out.push(items[0]); continue }
    mergedAny = true
    const keep = items.find((p) => String(p.id || '').startsWith('p_')) || items[0]
    let copies = []
    for (const p of items) copies = copies.concat(Array.isArray(p.copies) ? p.copies : [])
    copies = dedupeCopies(copies)
    const brand = items.map((p) => p.brand).find(Boolean) || ''
    const category = items.map((p) => p.category).find(Boolean) || ''
    for (const p of items) if (p.id !== keep.id) idMap[p.id] = keep.id
    out.push({ ...keep, brand, category, copies })
  }
  if (!mergedAny) {
    try { localStorage.setItem('mig_merge_dup_products_v1', '1') } catch (e) {}
    return { products, samples, orders }
  }
  try { localStorage.setItem('mig_merge_dup_products_v1', '1') } catch (e) {}
  return {
    products: out,
    samples: (samples || []).map((s) => (s && idMap[s.productId] ? { ...s, productId: idMap[s.productId] } : s)),
    orders: (orders || []).map((o) => (o && idMap[o.productId] ? { ...o, productId: idMap[o.productId] } : o)),
  }
}

// 存量样品分类回填：样品早期没有 category 字段（分类功能 2026-09 新增）。
// 启动时对仍为空的样品，用「样品名 ↔ 产品名」做双向包含匹配，取名称最长的产品继承其分类。
// 幂等：只填空分类、绝不覆盖已有分类；匹配不上保持空，等用户在编辑页手动补。
function backfillSampleCategories(samples, products) {
  const norm = (x) => String(x || '').replace(/\s+/g, '')
  const pool = (products || [])
    .map((p) => ({ n: (p.name || '').trim(), c: (p.category || '').trim() }))
    .filter((p) => p.n && p.c)
  if (!pool.length) return samples
  return (samples || []).map((s) => {
    if ((s.category || '').trim()) return s   // 已有分类不动
    const name = norm(s.name)
    if (!name) return s
    let best = null
    for (const p of pool) {
      const pn = norm(p.n)
      if (name.includes(pn) || pn.includes(name)) {
        if (!best || pn.length > best.len) best = { c: p.c, len: pn.length }   // 名称越长越精确
      }
    }
    return best ? { ...s, category: best.c } : s
  })
}

// 样品名称归一化：用于「同名合并」的判等。
// 处理复制粘贴/手输带来的视觉同名但字符串不同的情况：
//   中间空格、全角空格、不间断空格、零宽字符、全角字母数字、大小写差异。
export function normSampleNameKey(x) {
  return String(x || '')
    .replace(/[\u200b-\u200f\ufeff\u00ad\u2060\u2028\u2029]/g, '') // 零宽/不可见字符
    .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)) // 全角→半角
    .replace(/\s+/g, '')  // 折叠所有空白（含全角空格 \u3000、不间断空格 \u00a0）
    .toLowerCase()
}

// 把「同名」的多个样品（即历史按账号拆分的产物）合并为一条实体。
// 早期数据模型「一个样品属于一个账号」，同一产品发给多个账号会存成多条；
// 新模型为「样品归属多账号」（accounts 数组）：一个产品一条，物流共享、执行状态按账号独立。
// 注①：早期分组条件为「名称 + productId」，但历史数据 productId 常为空/不一致导致漏合并，现只按名称分组。
// 注②：名称判等走 normSampleNameKey 归一化，避免「洁比兔 湿巾 / 洁比兔湿巾」这类空格差异漏合并。
// 注③：统计值读取顺序为 countsByAccount[账号] → 顶层 publishCount/orderCount。
//       新模型把次数存在 countsByAccount 里，顶层只是聚合影子字段；若直接读顶层，
//       会把「旧条目的小数值」覆盖掉「新条目的大数值」，造成发布次数凭空丢失。
function mergeSplitSamples(samples) {
  const groups = new Map()
  for (const s of samples) {
    const key = normSampleNameKey(s.name)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(s)
  }
  const out = []
  const idMap = {}   // 所有旧 id → 保留的实体 id
  for (const [, items] of groups) {
    if (items.length === 1) {
      const s = items[0]
      idMap[s.id] = s.id
      out.push(s)
      continue
    }
    const keep = items[0]   // 沿用第一条的 id，尽量不影响已有引用
    const accounts = []
    const execByAccount = {}
    const countsByAccount = {}
    const links = []
    const linkSeen = new Set()
    // 逐条把 (账号 → 计数/状态) 累进来；同账号重复时取「较大值」而非覆盖
    const mergeOne = (acc, exec, cnt, oc, lp) => {
      if (!acc) return
      const idx = accounts.indexOf(acc)
      if (idx === -1) {
        accounts.push(acc)
        execByAccount[acc] = exec
        countsByAccount[acc] = { publishCount: cnt, orderCount: oc, lastPublishAt: lp }
        return
      }
      // 同账号重复（异常数据）：执行状态取第一个非空；计数取较大值，日期取较晚
      if (!execByAccount[acc] && exec) execByAccount[acc] = exec
      const cur = countsByAccount[acc]
      countsByAccount[acc] = {
        publishCount: Math.max(cnt, cur.publishCount || 0),
        orderCount: Math.max(oc, cur.orderCount || 0),
        lastPublishAt: (lp > (cur.lastPublishAt || '')) ? lp : (cur.lastPublishAt || ''),
      }
    }
    for (const s of items) {
      const st = s.status
      const exec = EXEC_STATUS[st] ? st : null
      const perAcc = (s.countsByAccount && typeof s.countsByAccount === 'object') ? s.countsByAccount : null
      const accList = (Array.isArray(s.accounts) && s.accounts.length) ? s.accounts
        : (s.account ? [s.account] : [])
      if (perAcc && Object.keys(perAcc).length) {
        // 优先用按账号明细（新模型），避免顶层聚合值把明细覆盖掉
        for (const a of Object.keys(perAcc)) {
          const c = perAcc[a] || {}
          mergeOne(String(a).trim(), exec, Number(c.publishCount) || 0, Number(c.orderCount) || 0, c.lastPublishAt || '')
        }
        // 明细里没覆盖到的账号，用顶层值兜底补上
        for (const a of accList) {
          const acc = String(a || '').trim()
          if (acc && !perAcc[acc]) mergeOne(acc, exec, Number(s.publishCount) || 0, Number(s.orderCount) || 0, s.lastPublishAt || '')
        }
      } else {
        for (const a of accList) {
          mergeOne(String(a || '').trim(), exec, Number(s.publishCount) || 0, Number(s.orderCount) || 0, s.lastPublishAt || '')
        }
      }
      for (const l of (Array.isArray(s.links) ? s.links : [])) {
        if (l && l.url && !linkSeen.has(l.url)) { linkSeen.add(l.url); links.push(l) }
      }
      idMap[s.id] = keep.id
    }
    if (accounts.length === 0) {
      // 极端情况：拆分的条目都没账号，退回保留单条原样
      idMap[keep.id] = keep.id
      out.push(keep)
      continue
    }
    // 物流状态：任一账号已到货/拍摄/发布/放弃 → 视为已到货（一个产品一份物流）
    const arrived = items.some((s) => ['arrived', 'shot', 'published', 'abandoned'].includes(s.status))
    out.push({
      ...keep,
      accounts,
      account: accounts[0],
      logistics: arrived ? 'arrived' : 'un_arrived',
      execByAccount,
      countsByAccount,
      links,
      status: undefined, // 交给 normalizeSample 重算
    })
  }
  return { merged: out, idMap }
}

// 发布记录 → 样品 的归属索引。记录本身只存 sampleId，但历史上同名样品可能被重复创建
// （记录挂在其中一条上），另一条同名样品就「明明发布过却显示从未发布」（用户反馈）。
// 这里额外建一份「同名样品」兜底索引：**只收录自己就有记录的样品**，
// 没有记录的同名样品按名字继承，保证提醒/统计口径正确；有自己记录的仍按 ID 精确取，不会串。
const normSampleName = (v) => String(v || '').replace(/\s+/g, '')
function buildPublishIndex(samples, records) {
  const byId = {}
  for (const r of (records || [])) {
    if (!r.sampleId) continue
    if (!byId[r.sampleId]) byId[r.sampleId] = []
    byId[r.sampleId].push(r)
  }
  const byName = {}
  for (const s of (samples || [])) {
    const n = normSampleName(s && s.name)
    if (!n || byName[n]) continue
    const own = byId[s.id]
    if (own && own.length) byName[n] = own
  }
  return { byId, byName }
}

// 从出单台账回填各账号「最后出单日期」：老数据 countsByAccount 里缺这个字段，
// 会导致「出单后又发几条」算不准、进而把出过单的老爆款误判自动放弃。只补空值，不覆盖更新的日期。
function backfillOrderLastAt(samples, orders) {
  if (!Array.isArray(orders) || !orders.length) return samples || []
  const latest = {}
  for (const o of orders) {
    if (!o || !o.sampleId) continue
    const acc = mapAccount(o.account) || ''
    const date = String(o.date || '')
    if (!date) continue
    if (!latest[o.sampleId]) latest[o.sampleId] = {}
    if (acc) {
      if (!latest[o.sampleId][acc] || date > latest[o.sampleId][acc]) latest[o.sampleId][acc] = date
    } else if (!latest[o.sampleId].__any || date > latest[o.sampleId].__any) {
      latest[o.sampleId].__any = date
    }
  }
  return (samples || []).map((s) => {
    const m = latest[s.id]
    if (!m) return s
    const countsByAccount = { ...(s.countsByAccount || {}) }
    let changed = false
    for (const a of getAccounts(s)) {
      const prev = countsByAccount[a] || {}
      const at = m[a] || m.__any || ''
      if (at && !prev.lastOrderAt) {
        countsByAccount[a] = { ...prev, lastOrderAt: at }
        changed = true
      }
    }
    return changed ? { ...s, countsByAccount } : s
  })
}

// 由发布记录重算样品按账号统计（发布条数/最近发布），并同步顶层聚合字段，纯函数
function aggregatePublish(samples, records) {
  const { byId, byName } = buildPublishIndex(samples, records)
  return (samples || []).map((s) => {
    // 自己有记录按 ID 精确取；没有记录的同名样品按名字继承（重复创建的样品不会再「从未发布」）
    const list = (byId[s.id] && byId[s.id].length) ? byId[s.id] : (byName[normSampleName(s.name)] || byId[s.id])
    const accounts = getAccounts(s)
    const countsByAccount = { ...(s.countsByAccount || {}) }
    let changed = false
    for (const a of accounts) {
      if (!countsByAccount[a]) { countsByAccount[a] = { publishCount: 0, orderCount: Number(s.orderCount) || 0, lastPublishAt: '' }; changed = true }
    }
    if (list && list.length) {
      const perAcct = {}
      for (const r of list) {
        const rAccs = (Array.isArray(r.accounts) && r.accounts.length ? r.accounts : accounts)
          .map((a) => mapAccount(a)).filter((a) => accounts.includes(a))
        const qty = recordQty(r.qty)
        const targets = rAccs.length ? rAccs : accounts
        for (const a of targets) {
          if (!perAcct[a]) perAcct[a] = { count: 0, dates: [] }
          perAcct[a].count += qty
          if (r.publishDate) perAcct[a].dates.push(r.publishDate)
        }
      }
      for (const a of Object.keys(perAcct)) {
        const c = perAcct[a]
        const prev = countsByAccount[a] || {}
        const lastOrderAt = prev.lastOrderAt || ''
        // 统计最后出单日期之后发了多少条；缺最后出单日期时保守记 0，不用总发布数兜底
        const sortedDates = c.dates.filter(Boolean).sort()
        let sinceOrder = 0
        if (lastOrderAt) {
          sinceOrder = sortedDates.filter((d) => d > lastOrderAt).length
        }
        countsByAccount[a] = {
          publishCount: c.count,
          orderCount: Number(prev.orderCount) || 0,
          lastPublishAt: sortedDates.slice(-1)[0] || '',
          lastOrderAt: lastOrderAt,
          publishesSinceLastOrder: sinceOrder,
        }
        changed = true
      }
    } else {
      // 无任何发布记录：清零各账号残留影子计数（保留出单数与最后出单日期），
      // 与 recomputeSamplePublish 同口径，避免删光记录后旧条数残留。
      for (const a of accounts) {
        const prev = countsByAccount[a] || {}
        countsByAccount[a] = {
          publishCount: 0,
          orderCount: Number(prev.orderCount) || 0,
          lastPublishAt: '',
          lastOrderAt: prev.lastOrderAt || '',
          publishesSinceLastOrder: 0,
        }
        changed = true
      }
    }
    if (!changed) return s
    const next = { ...s, countsByAccount, publishHistory: list && list.length ? list.map((r) => ({ recordId: r.id, publishDate: r.publishDate, accounts: r.accounts || [], qty: recordQty(r.qty) })) : [] }
    const agg = getAggregateCounts(next)
    next.publishCount = agg.publishCount
    next.orderCount = agg.orderCount
    next.lastPublishAt = agg.lastPublishAt
    next.status = recomputeTopStatus(next)
    return next
  })
}

// 比较两版「按账号发布统计」是否等价（忽略对象键顺序），用于判断是否需要 bump updatedAt。
function sameAccountCounts(a, b) {
  const A = a || {}, B = b || {}
  const keys = Object.keys(A)
  if (keys.length !== Object.keys(B).length) return false
  const num = (v) => Number(v) || 0
  const str = (v) => String(v || '')
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(B, k)) return false
    const x = A[k] || {}, y = B[k] || {}
    if (num(x.publishCount) !== num(y.publishCount)) return false
    if (num(x.orderCount) !== num(y.orderCount)) return false
    if (str(x.lastPublishAt) !== str(y.lastPublishAt)) return false
    if (str(x.lastOrderAt) !== str(y.lastOrderAt)) return false
    if (num(x.publishesSinceLastOrder) !== num(y.publishesSinceLastOrder)) return false
  }
  return true
}

// 由发布记录重算样品按账号统计（发布历史/最近发布/发布条数），保留各账号出单数。
// 纯函数，模块级导出以便回归脚本直连；组件内通过同名闭包引用。
export function recomputeSamplePublishPure(samples, records) {
  const { byId, byName } = buildPublishIndex(samples, records)
  return (samples || []).map((sm) => {
    // 自己有记录按 ID 精确取；没有记录的同名样品按名字继承（重复创建的样品不会再「从未发布」）
    const list = (byId[sm.id] && byId[sm.id].length) ? byId[sm.id] : (byName[normSampleName(sm.name)] || byId[sm.id])
    const accounts = getAccounts(sm)
    const countsByAccount = { ...(sm.countsByAccount || {}) }
    let changed = false
    for (const a of accounts) {
      if (!countsByAccount[a]) { countsByAccount[a] = { publishCount: 0, orderCount: Number(sm.orderCount) || 0, lastPublishAt: '' }; changed = true }
    }
    if (list && list.length) {
      const perAcct = {}
      // 先收集「明确写了账号」的记录归属集合，作为无账号老记录的兜底依据
      const explicit = new Set()
      for (const r of list) {
        const raw = Array.isArray(r.accounts) ? r.accounts.map((a) => mapAccount(a)).filter(Boolean) : []
        for (const a of raw) if (accounts.includes(a)) explicit.add(a)
      }
      for (const r of list) {
        // 记录里写了账号、但那些账号不属于这个样品 → 不能算到样品现有账号头上
        const raw = Array.isArray(r.accounts) ? r.accounts.map((a) => mapAccount(a)).filter(Boolean) : []
        const rAccs = raw.filter((a) => accounts.includes(a))
        if (raw.length && rAccs.length === 0) continue
        // 记录本身没写账号 → 老数据。单账号样品直接算给该账号；多账号样品只补到
        // 明确出现过的账号，新换进来的账号不继承历史账号的发布数。
        const qty = recordQty(r.qty)
        const targets = rAccs.length
          ? rAccs
          : (accounts.length === 1 ? accounts : [...explicit])
        for (const a of targets) {
          if (!perAcct[a]) perAcct[a] = { count: 0, dates: [] }
          perAcct[a].count += qty
          if (r.publishDate) perAcct[a].dates.push(r.publishDate)
        }
      }
      // 按当前账号全集重建，避免旧账号残留数被新账号继承
      for (const a of accounts) {
        const pc = perAcct[a]
        const dates = pc ? pc.dates.filter(Boolean).sort() : []
        const prev = countsByAccount[a] || {}
        const lastOrderAt = prev.lastOrderAt || ''
        // 最后出单日期之后发了几条；缺最后出单日期时保守记 0，不能拿总发布数兜底（否则出过单的老爆款会被误判自动放弃）
        const sinceOrder = lastOrderAt ? dates.filter((d) => d > lastOrderAt).length : 0
        countsByAccount[a] = {
          publishCount: pc ? pc.count : 0,
          orderCount: Number(prev.orderCount) || 0,
          lastPublishAt: dates.slice(-1)[0] || '',
          lastOrderAt,
          publishesSinceLastOrder: sinceOrder,
        }
        changed = true
      }
    } else {
      // 样品已无任何发布记录（含同名继承记录）：把各账号残留影子计数清零，
      // 只保留出单数。否则删光记录后 countsByAccount 仍留旧条数，
      // 「发布不足10」会按旧条数继续挂着（用户反馈：记录删完仍显示已发 3 条）。
      for (const a of accounts) {
        const prev = countsByAccount[a] || {}
        countsByAccount[a] = {
          publishCount: 0,
          orderCount: Number(prev.orderCount) || 0,
          lastPublishAt: '',
          lastOrderAt: prev.lastOrderAt || '',
          publishesSinceLastOrder: 0,
        }
        changed = true
      }
    }
    const agg = getAggregateCounts({ ...sm, countsByAccount })
    // 有发布条数就一定是拍过的：把样品上的 isShot 开关一并补正，
    // 否则「已发布」会被 isShot:false 压回「未拍」（用户反馈）。
    const needShot = agg.publishCount > 0 && sm.isShot !== true
    if (!changed && !needShot) return sm
    const publishHistory = list && list.length
      ? list.map((r) => ({ recordId: r.id, publishDate: r.publishDate, accounts: r.accounts || [], qty: recordQty(r.qty) }))
      : []
    const next = {
      ...sm,
      countsByAccount,
      publishHistory,
      ...(needShot ? { isShot: true } : {}),
    }
    next.publishCount = agg.publishCount
    next.orderCount = agg.orderCount
    next.lastPublishAt = agg.lastPublishAt
    next.status = recomputeTopStatus(next)
    // 统计真变了才 bump updatedAt：Gist 同步按 updatedAt 做 LWW（同时间戳云端胜出，
    // 见 sync.js mergeArrayById）。此前回写了 countsByAccount 却不动时间戳，
    // 刚记的发布数会在同步时被云端旧快照盖回 0（发布记录 4 条但样品统计 0）。
    // 只在真变化时才 bump，避免每次打开页面都无谓触发一轮同步。
    const statsChanged =
      (Number(next.publishCount) || 0) !== (Number(sm.publishCount) || 0) ||
      (Number(next.orderCount) || 0) !== (Number(sm.orderCount) || 0) ||
      String(next.lastPublishAt || '') !== String(sm.lastPublishAt || '') ||
      String(next.status || '') !== String(sm.status || '') ||
      next.isShot !== sm.isShot ||
      JSON.stringify(publishHistory) !== JSON.stringify(sm.publishHistory || []) ||
      !sameAccountCounts(countsByAccount, sm.countsByAccount)
    if (statsChanged) next.updatedAt = Math.max(Number(sm.updatedAt) || 0, Date.now())
    return next
  })
}

// 一次性补录：两轴模型上线前，「已发布」只是样品上的一个开关（顶层 status / execByAccount），
// 既没有发布记录、也没有发布条数。迁移后这类样品会因为「条数 = 0」被重算回「已拍未发」，
// 并一直挂在待发布提醒里。此处按残留的 execByAccount='published' 标记，给这些（样品,账号）
// 补一条「历史发布」记录（legacy: true），使 状态 / 次数 / 记录表 三者一致。
// 只执行一次（mig_legacy_pub_v1），已有条数或已有该账号记录的不补，已归档的不动。
// 日期口径：统一落到 LEGACY_PUB_DATE（2026-09-01）。
// 历史上曾按 lastPublishAt / 截止日(deadline) / 收货日 还原，但截止日常在未来，
// 导致补录记录出现「未来发布日期」，故统一固定到一个确定的过去日期。
export const LEGACY_PUB_DATE = '2026-09-01'
export function backfillLegacyPublishRecords(samples, records) {
  const list = Array.isArray(records) ? [...records] : []
  let done = false
  try { done = localStorage.getItem('mig_legacy_pub_v1') === '1' } catch (e) {}
  if (done) return list
  try { localStorage.setItem('mig_legacy_pub_v1', '1') } catch (e) {}
  if (!Array.isArray(samples)) return list
  for (const s of samples) {
    if (!s || !s.id) continue
    if (s.archived || s.status === 'abandoned') continue
    const exec = (s.execByAccount && typeof s.execByAccount === 'object') ? s.execByAccount : {}
    for (const a of getAccounts(s)) {
      if (exec[a] !== 'published') continue
      const c = (s.countsByAccount && s.countsByAccount[a]) || null
      if ((Number(c && c.publishCount) || 0) > 0) continue              // 已有条数，说明记录/补记已存在
      if (list.some((r) => r.sampleId === s.id && (r.accounts || []).includes(a))) continue
      list.push({
        id: `legacy_${s.id}_${a}`,
        sampleId: s.id,
        productId: s.productId || '',
        accounts: [a],
        qty: 1,
        publishDate: LEGACY_PUB_DATE,
        createdAt: 0,      // 历史数据，不参与"最近创建"排序
        legacy: true,
      })
    }
  }
  return list
}

// 一次性订正：把历史补录（legacy:true，即「没有发布数据」才补的那批）记录的日期统一到 2026-09-01。
// 此前这类记录被按「截止日/收货日」还原，截止日常在未来 → 出现未来发布日（如 9/22）。
// 真实录入的记录（无 legacy 标记）一律不动。
function unifyLegacyPublishDate(records) {
  if (!Array.isArray(records)) return records
  // 幂等：每次启动都订正（不再靠标记只跑一次）。原因：标记设置后若又从旧备份恢复了数据、
  // 或其它补录路径重新产生了 legacy 记录，旧的「只跑一次」会让未来日期残留。
  // legacy=true 的记录全部来自系统补录（用户手动添加的不带 legacy），统一到 LEGACY_PUB_DATE 无误伤。
  let changed = false
  const out = records.map((r) => {
    if (r && r.legacy && r.publishDate !== LEGACY_PUB_DATE) { changed = true; return { ...r, publishDate: LEGACY_PUB_DATE } }
    return r
  })
  if (changed) { try { localStorage.setItem('mig_legacy_pub_date_unify_v1', '1') } catch (e) {} }
  return out
}

// 一次性补正：有发布记录（publishCount > 0）却仍停在物流阶段/已拍摄等状态的历史样品 → 对应账号置为「已发布」。
// 只执行一次（靠 mig_publish_status_v1 标记），之后用户手动改状态不会被反复覆盖回去。
// 已放弃的不动，尊重用户与自动放弃规则的判断。
function backfillPublishedStatus(samples) {
  let marker = '0'
  try { marker = localStorage.getItem('mig_publish_status_v1') || '0' } catch (e) {}
  if (marker === '1') return samples
  try { localStorage.setItem('mig_publish_status_v1', '1') } catch (e) {}
  if (!Array.isArray(samples)) return samples
  return samples.map((s) => {
    if (!s) return s
    const execByAccount = { ...(s.execByAccount || {}) }
    let changed = false
    for (const a of getAccounts(s)) {
      const c = s.countsByAccount?.[a]
      const pub = Number(c?.publishCount) || 0
      const cur = execByAccount[a]
      if (pub > 0 && cur !== 'published' && cur !== 'abandoned') {
        execByAccount[a] = 'published'
        changed = true
      }
    }
    if (!changed) return s
    const next = { ...s, execByAccount }
    next.status = recomputeTopStatus(next)
    return next
  })
}

export function StoreProvider({ children }) {
  const [data, setData] = useState(loadData)
  // 首屏加载：应用刚打开时先显示 loading，数据就绪后再放开页面
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // 数据本机同步读取，这里给一个可见的启动加载窗口，避免 loading 一闪而过
    const t = setTimeout(() => setLoading(false), 350)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    const str = JSON.stringify(data)
    // 只有内容真的变了才写盘+标脏：加载时的数据自愈/迁移会重复落盘，
    // 无条件标脏的话「本机没改」永远判不出来，打开页面又要白跑一趟同步。
    if (str === localStorage.getItem(STORAGE_KEY)) return
    localStorage.setItem(STORAGE_KEY, str)
    markLocalDirty()
  }, [data])

  // 自动生成发布计划：**已按用户要求关闭**（2026-10-21「不生成发布计划了，我自己手动建吧」）。
  // 想恢复就把下面的 AUTO_PLAN 改回 true，逻辑原样保留（每账号每天最多 5 条、排满顺延）。
  const AUTO_PLAN = false
  useEffect(() => {
    if (!AUTO_PLAN) return
    const MAX_PLANS_PER_DAY = 5   // 每个账号每天最多排 5 条
    const desired = new Map()
    for (const s of data.samples || []) {
      if (!s || s.archived || s.status === 'abandoned') continue
      for (const a of getAccounts(s)) {
        if (!isHotAccount(s, a)) continue
        if (accountDue(s, a)) {
          desired.set(`${s.id}|${a}`, { name: s.name, account: a })
        }
      }
    }
    setData((prev) => {
      const plans = prev.publishPlans || []
      let changed = false
      // 删除「未完成」但已不到点的自动计划；完成的保留
      const kept = plans.filter((p) => {
        if (p.autoKey && !p.done && !desired.has(p.autoKey)) { changed = true; return false }
        return true
      })
      // 「账号 + 日期」已被占用的**待发**条数（手动 + 自动都算，已完成的腾出位置）
      const used = new Map()
      // 已有「产品 + 账号」的待发计划（不分日期）：有就不再自动补，避免出现两行一模一样
      // （用户反馈 oily女维 ×1 / ×2 两条重复 —— 手动那条没有 autoKey，旧逻辑认不出来）
      const pendingPair = new Set()
      const dayKey = (p) => `${String(p.name || '').trim()}|${p.account}|${p.planDate || todayStr()}`
      for (const p of kept) {
        if (!p || !p.account || p.done) continue
        const d = p.planDate || todayStr()
        const k = `${p.account}|${d}`
        used.set(k, (used.get(k) || 0) + 1)
        pendingPair.add(`${String(p.name || '').trim()}|${p.account}`)
      }
      // 从今天开始找第一个还没排满的日期，占一个位并返回
      const takeDate = (account) => {
        let d = todayStr()
        for (let i = 0; i < 60; i++) {
          const k = `${account}|${d}`
          if ((used.get(k) || 0) < MAX_PLANS_PER_DAY) {
            used.set(k, (used.get(k) || 0) + 1)
            return d
          }
          d = addDays(d, 1)
        }
        return d
      }
      // 补缺失：同一 key 只要还有**未完成**的计划就不再补；已完成的不再挡住新的；
      // 另外「该产品 + 该账号」已经有待发计划时也不再补（手动计划同样算数）
      for (const [key, v] of desired) {
        const pair = `${String(v.name || '').trim()}|${v.account}`
        if (kept.some((p) => p.autoKey === key && !p.done)) continue
        if (pendingPair.has(pair)) continue
        kept.push({
          id: 'auto_' + Math.random().toString(36).slice(2, 8),
          autoKey: key, name: v.name, account: v.account, qty: 1,
          planDate: takeDate(v.account), auto: true, createdAt: Date.now(), updatedAt: Date.now(),
        })
        pendingPair.add(pair)
        changed = true
      }
      // 清理已经产生的重复：自动计划与另一条待发计划「同产品+账号+同一天」时，删掉自动那条
      // （保留用户手动建的那条，连同它的数量）
      const deduped = kept.filter((p) => {
        if (!p || !p.auto || p.done) return true
        const dup = kept.some((o) => o !== p && !o.done && o.account === p.account && dayKey(o) === dayKey(p))
        if (dup) changed = true
        return !dup
      })
      if (deduped.length !== kept.length) {
        return { ...prev, publishPlans: deduped }
      }
      if (!changed) return prev
      return { ...prev, publishPlans: kept }
    })
  }, [data.samples, data.publishRecords])

  // 手动发布计划自动完成：**计划当天**该产品在这个账号下的发布条数累计达到计划数量
  // → 标记 done，卡片里就不再显示这条计划。
  // 用户反馈「我加了发布记录，发布计划怎么没消失」—— 记了发布就该把对应计划销掉；
  // 但只认**同一天**的发布记录（用户要求「日期要是同一天的才能撤销」），
  // 隔天补记的旧发布不算这条计划已完成。
  // 自动计划（autoKey）由上面的「到点才生成」规则处理，这里不动。
  useEffect(() => {
    setData((prev) => {
      const plans = prev.publishPlans || []
      const recs = prev.publishRecords || []
      if (!plans.length || !recs.length) return prev
      const nameBySample = new Map()
      for (const s of prev.samples || []) nameBySample.set(s.id, String(s.name || '').trim())
      let changed = false
      const next = plans.map((p) => {
        if (p.done || p.autoKey) return p
        const qty = Number(p.qty) > 0 ? Number(p.qty) : 1
        const planDate = p.planDate || todayStr()
        const name = String(p.name || '').trim()
        let total = 0
        for (const r of recs) {
          if (nameBySample.get(r.sampleId) !== name) continue
          const accs = Array.isArray(r.accounts) && r.accounts.length ? r.accounts : []
          if (!accs.includes(p.account)) continue
          // 只有「计划同一天」的发布记录才算这条计划已完成
          if (String(r.publishDate || '') !== planDate) continue
          total += recordQty(r.qty)
        }
        if (total >= qty) {
          changed = true
          return { ...p, done: true, doneAt: Date.now(), autoDone: true }
        }
        return p
      })
      if (!changed) return prev
      return { ...prev, publishPlans: next }
    })
  }, [data.publishPlans, data.publishRecords, data.samples])

  // 自动放弃规则（按账号粒度）：同一个样品的某个账号，发布满 AUTO_ABANDON_PUBLISH_COUNT 条视频
  // 却始终 0 出单 → 该账号自动置为「放弃」，并在总览页提醒。
  // 已放弃 / 用户手动处理过该账号(abandonDismissedByAccount)的不再重复处理，避免覆盖用户意图。
  useEffect(() => {
    const list = data.samples
    if (!Array.isArray(list) || list.length === 0) return
    let changed = false
    const next = list.map((s) => {
      const accounts = getAccounts(s)
      const execByAccount = { ...(s.execByAccount || {}) }
      const dismiss = { ...(s.abandonDismissedByAccount || {}) }
      let sampleChanged = false
      for (const a of accounts) {
        if (execByAccount[a] === 'abandoned') continue
        if (dismiss[a]) continue   // 用户人工保留/恢复过的账号，不再被自动放弃覆盖
        const c = s.countsByAccount?.[a]
        const pub = Number(c?.publishCount) || 0
        const ord = Number(c?.orderCount) || 0
        // 出单后发布条数；字段缺失时保守记 0，不用总发布数兜底，避免信息不全误杀出过单的样品
        const sinceOrder = Number(c?.publishesSinceLastOrder) || 0
        if (ord > 0 && sinceOrder >= AUTO_ABANDON_PUBLISH_COUNT) {
          // 出过单后又发满N条没新单 → 自动放弃
          execByAccount[a] = 'abandoned'
          dismiss[a] = false
          sampleChanged = true
        } else if (ord === 0 && pub >= AUTO_ABANDON_PUBLISH_COUNT) {
          // 从没出单发满N条 → 标记为建议放弃，由用户决定
          // 用户之前点过保留的，记录当时发布数；再发5条后重新提醒
          const dismissCount = s.suggestDismissCount?.[a]
          if (dismissCount != null) {
            if (pub - Number(dismissCount) >= AUTO_ABANDON_PUBLISH_COUNT) {
              // 又发了5条，重新提醒，清除保留记录
              delete s.suggestDismissCount[a]
              if (!s.suggestAbandonedByAccount) s.suggestAbandonedByAccount = {}
              if (!s.suggestAbandonedByAccount[a]) {
                s.suggestAbandonedByAccount[a] = true
                sampleChanged = true
              }
            } else {
              // 还在保留期内，确保不显示
              if (s.suggestAbandonedByAccount && s.suggestAbandonedByAccount[a]) {
                delete s.suggestAbandonedByAccount[a]
                sampleChanged = true
              }
            }
          } else {
            if (!s.suggestAbandonedByAccount) s.suggestAbandonedByAccount = {}
            if (!s.suggestAbandonedByAccount[a]) {
              s.suggestAbandonedByAccount[a] = true
              sampleChanged = true
            }
          }
        }
      }
      if (!sampleChanged) return s
      changed = true
      const u = { ...s, execByAccount, abandonDismissedByAccount: dismiss, autoAbandoned: true, autoAbandonedAt: Date.now() }
      u.status = recomputeTopStatus(u)
      return u
    })
    if (!changed) return   // 没有需要处理的样品时必须 early return，否则会无限循环
    setData((d) => ({ ...d, samples: next }))
  }, [data.samples])

  const addProduct = useCallback((product) => {
    const now = Date.now()
    const newProduct = {
      id: uid(),
      name: squashName(product.name),
      brand: product.brand || '',
      category: product.category || '',
      cover: product.cover || '',
      createdAt: now,
      updatedAt: now,
      copies: [],
    }
    setData((d) => ({ ...d, products: [newProduct, ...d.products] }))
    return newProduct.id
  }, [])

  const deleteProduct = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, products: d.products.filter((p) => p.id !== id) }))
  }, [])

  const updateProduct = useCallback((id, patch) => {
    const nextPatch = patch?.name ? { ...patch, name: squashName(patch.name) } : patch
    setData((d) => ({
      ...d,
      products: d.products.map((p) => (p.id === id ? { ...p, ...nextPatch, updatedAt: Date.now() } : p)),
    }))
  }, [])


  const getSavings = useCallback(() => {
    return data.savingsData || { monthlyGoal: 6000, records: {} }
  }, [data.savingsData])

  const updateSavings = useCallback((monthKey, patch) => {
    setData((d) => {
      const oldData = d.savingsData || { monthlyGoal: 5000, records: {} }
      const records = { ...oldData.records }
      const old = records[monthKey] || {}
      records[monthKey] = { ...old, ...patch, updatedAt: Date.now() }
      return { ...d, savingsData: { ...oldData, records, updatedAt: Date.now() } }
    })
  }, [])

  const setSavings = useCallback((patch) => {
    setData((d) => {
      const next = { ...d, savingsData: { ...(d.savingsData || defaultData.savingsData), ...patch, updatedAt: Date.now() } }
      // investments 记录补时间戳
      if (Array.isArray(next.savingsData.investments)) {
        next.savingsData.investments = next.savingsData.investments.map((iv) =>
          iv && iv.id ? { ...iv, updatedAt: Date.now() } : iv
        )
      }
      // 即时写入 localStorage（不依赖 useEffect 的延迟写入）
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
        markLocalDirty()
      } catch(e) { console.warn('[setSavings] save error:', e) }
      return next
    })
  }, [])

  const reorderProducts = useCallback((orderedIds) => {
    setData((d) => {
      const map = new Map(d.products.map((p) => [p.id, p]))
      const reordered = orderedIds.map((id) => map.get(id)).filter(Boolean)
      const extra = d.products.filter((p) => !orderedIds.includes(p.id))
      return { ...d, products: [...reordered, ...extra] }
    })
  }, [])

  const reorderSamples = useCallback((orderedIds) => {
    setData((d) => {
      const map = new Map(d.samples.map((s) => [s.id, s]))
      const reordered = orderedIds.map((id) => map.get(id)).filter(Boolean)
      const extra = d.samples.filter((s) => !orderedIds.includes(s.id))
      return { ...d, samples: [...reordered, ...extra] }
    })
  }, [])

  const addCopy = useCallback((productId, copy) => {
    const now = Date.now()
    const newCopy = {
      id: uid(),
      content: copy.content || '',
      topics: copy.topics || [],
      style: copy.style || '',
      used: false,
      usedDate: null,
      hasOrder: false,
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => {
      return {
        ...d,
        products: d.products.map((p) =>
          p.id === productId
            ? { ...p, copies: dedupeCopies([newCopy, ...p.copies]), updatedAt: now }
            : p
        ),
      }
    })
    return newCopy.id
  }, [])

  const addCopies = useCallback((productId, list) => {
    if (!list || list.length === 0) return
    const now = Date.now()
    setData((d) => {
      return {
        ...d,
        products: d.products.map((p) =>
          p.id === productId
            ? {
                ...p,
                updatedAt: now,
                // 写入即查重：新导入的列表本身、或与已有文案内容相同(含全角/零宽差异)的，立即合并
                copies: dedupeCopies([
                  ...list.map((c) => {
                    const hasOrder = !!c.hasOrder
                    const used = hasOrder || !!c.used
                    return {
                      id: uid(),
                      content: c.content || '',
                      topics: c.topics || [],
                      style: '',
                      used,
                      usedDate: used ? todayStr() : null,
                      hasOrder,
                      createdAt: now,
                      updatedAt: now,
                    }
                  }),
                  ...p.copies,
                ]),
              }
            : p
        ),
      }
    })
  }, [])

  // 编辑文案正文后立刻做一次普通同步：不等 12s 防抖，避免云端还留着旧正文，
  // 下次同步/换设备时被旧内容盖回来（用户反馈「删了的话题同步后又回来了」）
  const pushAfterEdit = useCallback(() => {
    const token = localStorage.getItem('backup_github_token')
    if (!token) return
    const gistId = localStorage.getItem('backup_gist_id')
    setTimeout(() => {
      syncAll(token.trim(), gistId).catch((e) => console.warn('[pushAfterEdit] 同步失败:', e.message))
    }, 150)
  }, [])

  // 话题管理器写回：产品话题池 + 每条文案的话题。
  // 关键点：
  //   ① 话题单独打 topicsUpdatedAt 时间戳，同步合并时按它裁决，
  //      不会被另一台设备「只是改了个标记」的动作连带盖回旧话题；
  //   ② **不刷文案自身的 updatedAt**：刷了等于宣称「这些文案的最新版本是我这份」，
  //      会把另一台设备刚改的正文/标记当成旧版本盖回去；
  //   ③ 立刻推一次云端，别等 12s 防抖——那个窗口里另一台设备完全可能先动这个产品。
  const setProductTopics = useCallback((productId, pool) => {
    const list = Array.isArray(pool) ? pool : []
    const now = Date.now()
    setData((d) => ({
      ...d,
      products: d.products.map((p) => {
        if (p.id !== productId) return p
        return {
          ...p,
          topics: [...list],
          topicsUpdatedAt: now,
          copies: (p.copies || []).map((c) => ({ ...c, topics: [...list], topicsUpdatedAt: now })),
        }
      }),
    }))
    pushAfterEdit()
  }, [pushAfterEdit])

  // 删除文案后自动强制同步到云端，防止云端残留数据把删掉的文案"复活"
  const forceSyncAfterDelete = useCallback(() => {
    const token = localStorage.getItem('backup_github_token')
    if (!token) return
    const gistId = localStorage.getItem('backup_gist_id')
    // 延迟执行：setData 后 useEffect 才异步写入 localStorage，
    // 立即同步会读到旧数据（含已删除文案），导致删除"复活"。
    setTimeout(async () => {
      // 两步走，避免「强制推送」把另一台设备这期间的新改动冲掉：
      // ① 先做一次普通同步（拉云端 → 逐条合并 → 写回），把别的设备的改动并进来。
      //    删除不会因此复活 —— deleteCopy 已经 recordDelete 写了墓碑，
      //    合并规则是「修改晚于删除才保留」，墓碑会拦住被删的那条。
      // ② 再强制推送：此时本地已是「云端 ∪ 本地」的并集，推回去不会丢任何人的改动。
      try {
        await syncAll(token.trim(), gistId)
      } catch (e) {
        console.warn('[forceSync] 删除后先合并失败（继续强制推送）:', e.message)
      }
      try {
        await syncAll(token.trim(), gistId, { forcePush: true })
      } catch (e) {
        console.warn('[forceSync] 删除后强制同步失败:', e.message)
      }
    }, 150)
  }, [])

  const deleteCopy = useCallback((productId, copyId) => {
    recordDelete('blogger_workbench_data_v1', copyId)
    setData((d) => {
      return {
        ...d,
        products: d.products.map((p) =>
          p.id === productId
            ? { ...p, copies: p.copies.filter((c) => c.id !== copyId), updatedAt: Date.now() }
            : p
        ),
      }
    })
    forceSyncAfterDelete()
  }, [forceSyncAfterDelete])

  // 清空某产品的全部文案（用于全量重新导入前，避免和旧文案重复）
  const clearCopies = useCallback((productId) => {
    setData((d) => {
      return {
        ...d,
        products: d.products.map((p) => {
          if (p.id !== productId) return p
          for (const c of p.copies || []) recordDelete('blogger_workbench_data_v1', c.id)
          return { ...p, copies: [], updatedAt: Date.now() }
        }),
      }
    })
    forceSyncAfterDelete()
  }, [forceSyncAfterDelete])

  // 话题池是独立字段：只在正文里删掉 #话题 时，池里那条不会自己消失，
  // 于是「正文删了话题、顶部话题行还在、同步后又像回来了」。
  // 这里按「旧正文有、新正文没有」差集，把话题从这条文案和产品话题池里一并摘掉。
  const topicsIn = (text) => new Set((String(text || '').match(/#[^#\s]+/g) || []).map((t) => t.trim()))

  const updateCopy = useCallback((productId, copyId, patch) => {
    if (!copyId) return
    const editingContent = !!(patch && typeof patch.content === 'string')
    setData((d) => {
      return {
        ...d,
        products: d.products.map((p) => {
          if (p.id !== productId) return p
          const now = Date.now()
          const target = (p.copies || []).find((c) => c.id === copyId)
          // 正文里被删掉 / 被改掉的话题
          //   removed = 旧正文有、新正文没有（话题被删）
          //   added   = 新正文有、旧正文没有（话题被改成新的 ← 以前漏了，导致「改话题没生效」）
          let removed = []
          let added = []
          if (editingContent && target) {
            const before = topicsIn(target.content)
            const after = topicsIn(patch.content)
            removed = [...before].filter((t) => !after.has(t))
            added = [...after].filter((t) => !before.has(t))
          }
          const nextCopies = p.copies.map((c) => {
            if (c.id !== copyId) return c
            const next = { ...c, ...patch, updatedAt: now }
            if (removed.length && Array.isArray(c.topics)) {
              next.topics = c.topics.filter((t) => !removed.includes(String(t).trim()))
            }
            if (added.length) {
              // 正文新增的话题要补进这条文案的话题表，否则顶部话题行看不到新话题
              // （注意用 next.topics：上面刚把删掉的话题摘掉，别又加回来）
              const cur = Array.isArray(next.topics) ? next.topics : (Array.isArray(c.topics) ? c.topics : [])
              const has = new Set(cur.map((t) => String(t).trim()))
              next.topics = [...cur, ...added.filter((t) => !has.has(t))]
            }
            // 话题变了要单独打 topicsUpdatedAt：同步合并时按它裁决，
            // 不会被另一台设备「只是改了个标记」的动作连带盖回旧话题
            if (removed.length || added.length) next.topicsUpdatedAt = now
            return next
          })
          // 仅当正文被修改时才去重，避免仅改 topics/style/used 等引发误合并
          const deduped = editingContent ? dedupeCopies(nextCopies) : nextCopies
          // 话题池：被删的话题若已没有任何文案带着，就从池里去掉（别处还在用的保留）
          let topics = p.topics
          if (Array.isArray(p.topics)) {
            if (removed.length) {
              const still = new Set(deduped.flatMap((c) => (c.topics || []).map((t) => String(t).trim())))
              topics = p.topics.filter((t) => !(removed.includes(String(t).trim()) && !still.has(String(t).trim())))
            }
            if (added.length) {
              const has = new Set(topics.map((t) => String(t).trim()))
              topics = [...topics, ...added.filter((t) => !has.has(t))]
            }
          }
          const out = { ...p, updatedAt: now, copies: deduped, ...(topics !== p.topics ? { topics } : {}) }
          if (removed.length || added.length) out.topicsUpdatedAt = now
          return out
        }),
      }
    })
    if (editingContent) pushAfterEdit()
  }, [pushAfterEdit])

  // 话题管理器改名 / 删除：把文案正文里的 #话题 标记一起改掉。
  // 之前只在话题数组里换名，正文里的旧标记还在 → 复制文案发出去仍是旧话题，
  // 用户反馈「修改话题保存了没生效」。
  // newTag 为空 = 删除该话题（正文里的标记也一并抹掉）。
  const renameProductTopic = useCallback((productId, oldTag, newTag) => {
    const oldBare = String(oldTag || '').replace(/^#/, '')
    const newBare = String(newTag || '').replace(/^#/, '')
    if (!oldBare || oldBare === newBare) return
    const now = Date.now()
    setData((d) => ({
      ...d,
      products: d.products.map((p) => {
        if (p.id !== productId) return p
        // 话题数组里换名/删除（按去掉 # 的名字精确匹配，不误伤 #话题A官方）
        const swap = (list) => (Array.isArray(list) ? list : [])
          .map((t) => {
            const bare = String(t || '').replace(/^#/, '')
            if (bare !== oldBare) return t
            return newBare ? '#' + newBare : null
          })
          .filter((t) => t !== null)
        const copies = (p.copies || []).map((c) => {
          const content = rewriteTopicInText(c.content, oldBare, newBare)
          const topics = swap(c.topics)
          const sameTopics = topics.length === (c.topics || []).length
            && topics.every((t, i) => t === (c.topics || [])[i])
          if (content === c.content && sameTopics) return c
          // 正文变了要刷 updatedAt；话题变了要刷 topicsUpdatedAt（同步合并时按它裁决）
          return {
            ...c,
            content,
            topics,
            updatedAt: content === c.content ? c.updatedAt : now,
            topicsUpdatedAt: now,
          }
        })
        return { ...p, updatedAt: now, topicsUpdatedAt: now, copies, topics: swap(p.topics) }
      }),
    }))
    pushAfterEdit()
  }, [pushAfterEdit])

  const addSample = useCallback((sample) => {
    const now = Date.now()
    // 归属账号多选 → 合并为一条实体（物流共享、执行状态按账号独立）
    const accs = (Array.isArray(sample.accounts) && sample.accounts.length
      ? sample.accounts
      : (sample.account ? [sample.account] : [])).map((a) => mapAccount(a)).filter(Boolean)
    const uniq = accs.length ? accs.filter((a, i) => accs.indexOf(a) === i) : ['']
    // 两轴模型：优先读 logistics/isShot/archived；兼容旧 status 单值
    const status = sample.status || 'un_arrived'
    const logistics = sample.logistics || (status === 'un_arrived' ? 'un_arrived' : 'arrived')
    const isShot = typeof sample.isShot === 'boolean'
      ? sample.isShot
      : (status === 'shot' || status === 'published')
    const archived = typeof sample.archived === 'boolean'
      ? sample.archived
      : (status === 'abandoned')
    const execByAccount = {}
    const countsByAccount = {}
    for (const a of uniq) if (a) countsByAccount[a] = { publishCount: 0, orderCount: 0, lastPublishAt: '' }
    const accList = uniq.filter(Boolean)
    const created = {
      id: uid(),
      name: squashName(sample.name),
      receiveDate: sample.receiveDate || '',
      deadline: sample.deadline || '',
      remark: sample.remark || '',
      category: sample.category || '',
      productId: sample.productId || '',
      isArrived: logistics === 'arrived',
      accounts: accList,
      account: accList[0] || '',
      logistics,
      isShot,
      archived,
      execByAccount,
      countsByAccount,
      links: (Array.isArray(sample.links) ? sample.links : []).filter((l) => l && l.url),
      publishHistory: [],
      lastPublishAt: '',
      publishCount: 0,
      orderCount: 0,
      status: recomputeTopStatus({ accounts: accList, logistics, execByAccount, isShot, archived }),
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, samples: [created, ...d.samples] }))
    return created.id
  }, [])

  const deleteSample = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => {
      // 删样品前记下 id→名称，供日后回收孤儿发布记录/出单（sampleId 悬空时按名称找回归属）
      try {
        const s = (d.samples || []).find((x) => x.id === id)
        if (s && s.name) {
          const cache = JSON.parse(localStorage.getItem('sample_name_cache_v1') || '{}') || {}
          cache[id] = s.name
          // 只保留最近 500 条，避免无限增长
          const keys = Object.keys(cache)
          if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete cache[k]
          localStorage.setItem('sample_name_cache_v1', JSON.stringify(cache))
        }
      } catch (e) {}
      // 同步清理关联，否则会残留孤儿数据：
      //   发布记录 → 删（离开样品无意义）
      //   出单台账 → 保留记录、只清 sampleId（真实收入，按 name 快照仍可见）
      return {
        ...d,
        samples: d.samples.filter((s) => s.id !== id),
        publishRecords: (d.publishRecords || []).filter((r) => r.sampleId !== id),
        orders: (d.orders || []).map((o) => (o.sampleId === id ? { ...o, sampleId: '' } : o)),
      }
    })
  }, [])

  const updateSample = useCallback((id, patch) => {
    setData((d) => {
      const old = d.samples.find((s) => s.id === id)
      const oldName = old?.name || ''
      const nextSamples = d.samples.map((s) => {
        if (s.id !== id) return s
        const next = { ...s, ...patch, updatedAt: Date.now() }
        if (typeof next.name === 'string') next.name = squashName(next.name)
        const accounts = getAccounts(next)
        const execByAccount = { ...(next.execByAccount || {}) }
        const countsByAccount = { ...(next.countsByAccount || {}) }
        let rec = false
        for (const a of accounts) {
          if (!(a in execByAccount)) { execByAccount[a] = null; rec = true }
          if (!(a in countsByAccount)) { countsByAccount[a] = { publishCount: 0, orderCount: 0, lastPublishAt: '' }; rec = true }
        }
        for (const a of Object.keys(execByAccount)) {
          if (!accounts.includes(a)) { delete execByAccount[a]; delete countsByAccount[a]; rec = true }
        }
        if (rec) { next.execByAccount = execByAccount; next.countsByAccount = countsByAccount }
        // 归属账号单独记时间戳：自动统计重算会刷新整条样品的 updatedAt，
        // 若只按整体 updatedAt 做 LWW，旧账号的快照可能把刚改好的账号归属盖回去。
        const prevAccounts = getAccounts(s)
        const accountsChanged = accounts.length !== prevAccounts.length || accounts.some((a, i) => a !== prevAccounts[i])
        if (accountsChanged) next.accountsUpdatedAt = Date.now()
        next.account = accounts[0] || ''
        const dismiss = { ...(next.abandonDismissedByAccount || {}) }
        let dismissChanged = false
        for (const a of accounts) {
          if (s.autoAbandonedByAccount && s.autoAbandonedByAccount[a] && execByAccount[a] && execByAccount[a] !== 'abandoned' && !dismiss[a]) {
            dismiss[a] = true; dismissChanged = true
          }
        }
        if (dismissChanged) next.abandonDismissedByAccount = dismiss
        // 手动把状态从「放弃」改回未拍/已拍：isArchivedSample 有「所有账号都是 abandoned 也算放弃」的兜底，
        // 只把 archived 写成 false 并不会生效（正是「改了状态不生效」的根因），
        // 必须同时把按账号的 abandoned 标记还原、清掉自动放弃/建议放弃记录，并按发布数还原执行状态。
        if (patch && patch.archived === false && isArchivedSample(old)) {
          const exec2 = { ...(next.execByAccount || {}) }
          const counts2 = { ...(next.countsByAccount || {}) }
          const dismiss2 = {}
          for (const a of accounts) {
            if (exec2[a] === 'abandoned') {
              const pub = Number(counts2[a]?.publishCount) || 0
              exec2[a] = pub > 0 ? 'published' : null
            }
            counts2[a] = { ...(counts2[a] || {}), publishesSinceLastOrder: 0 }
            dismiss2[a] = true
          }
          next.execByAccount = exec2
          next.countsByAccount = counts2
          // 旧 status 字段会参与 isArchivedSample 兜底，先清掉再复算，避免「改了还是放弃」
          delete next.status
          next.autoAbandoned = false
          next.autoAbandonedByAccount = {}
          next.suggestAbandonedByAccount = {}
          next.abandonDismissedByAccount = dismiss2
        }
        if (!next.logistics) next.logistics = getLogistics(next)
        next.status = recomputeTopStatus(next)
        return next
      })
      // 样品改名 → 同步更新出单台账、发布计划、待投流里的名字快照
      const newName = patch.name?.trim()
      if (newName && oldName && newName !== oldName) {
        const norm = (v) => String(v || '').replace(/\s+/g, '')
        const oldNorm = norm(oldName)
        // 关联产品按名称匹配：样品改名/改分类后，把同名产品的名称、分类一起对齐（不同步处理状态）
        const syncedProducts = (d.products || []).map((p) => {
          if (norm(p.name) !== oldNorm) return p
          const next = { ...p, updatedAt: Date.now() }
          next.name = newName
          if (patch.category != null && String(patch.category).trim() !== '') next.category = String(patch.category).trim()
          return next
        })
        return {
          ...d,
          samples: nextSamples,
          products: syncedProducts,
          orders: (d.orders || []).map((o) =>
            o.sampleId === id || norm(o.name) === oldNorm ? { ...o, name: newName } : o),
          publishPlans: (d.publishPlans || []).map((p) =>
            p.sampleId === id || norm(p.name) === oldNorm ? { ...p, name: newName } : p),
          adQueue: (d.adQueue || []).map((a) =>
            a.sampleId === id || norm(a.name) === oldNorm ? { ...a, name: newName } : a),
        }
      }
      // 只改分类（没改名）：把同名产品的分类对齐到样品分类
      if (patch.category != null && oldName) {
        const norm = (v) => String(v || '').replace(/\s+/g, '')
        const oldNorm = norm(oldName)
        const syncedProducts = (d.products || []).map((p) => {
          if (norm(p.name) !== oldNorm) return p
          const cat = String(patch.category).trim()
          if (cat === '') return p
          return { ...p, category: cat, updatedAt: Date.now() }
        })
        return { ...d, samples: nextSamples, products: syncedProducts }
      }
      return { ...d, samples: nextSamples }
    })
  }, [])

  // 按账号设置执行状态（物流共享、执行独立）
  const setAccountExec = useCallback((id, account, execKey) => {
    setData((d) => ({ ...d, samples: d.samples.map((s) => (s.id === id ? setExecStatus(s, account, execKey) : s)) }))
  }, [])

  // 设置物流状态（实体级共享）
  const setSampleLogistics = useCallback((id, key) => {
    setData((d) => ({ ...d, samples: d.samples.map((s) => (s.id === id ? setLogistics(s, key) : s)) }))
  }, [])

  // 取消归档（从「已放弃」恢复到在跟列表）：清 archived，把被置 abandoned 的账号按发布数还原，
  // 同时清掉自动放弃 / 建议放弃 / 驳回标记，避免恢复后又被判定归档。
  const restoreSample = useCallback((id) => {
    setData((d) => ({ ...d, samples: d.samples.map((s) => {
      if (s.id !== id) return s
      const accounts = getAccounts(s)
      const execByAccount = { ...(s.execByAccount || {}) }
      const countsByAccount = { ...(s.countsByAccount || {}) }
      const dismiss = {}
      for (const a of accounts) {
        const c = countsByAccount[a] || {}
        const pub = Number(c.publishCount) || 0
        execByAccount[a] = pub > 0 ? 'published' : null
        // 清掉残留的「出单后发布条数」，避免被旧阈值重新判定自动放弃；并标记人工保留，后续不再自动放弃
        countsByAccount[a] = { ...c, publishesSinceLastOrder: 0 }
        dismiss[a] = true
      }
      const next = {
        ...s,
        status: 'shot',   // 先占位非 abandoned，避免旧顶层 status 被 isArchivedSample 兜底判回归档
        archived: false,
        execByAccount,
        countsByAccount,
        autoAbandoned: false,
        autoAbandonedByAccount: {},
        suggestAbandonedByAccount: {},
        abandonDismissedByAccount: dismiss,
        updatedAt: Date.now(),
      }
      next.status = recomputeTopStatus(next)
      return next
    }) }))
  }, [])

  // 批量恢复「已归档但出过单」的样品：历史误把出过单的老爆款自动放弃归档，
  // 此函数把这类样品移回在跟列表。出过单口径：出单台账有记录，或 countsByAccount 任一账号 orderCount>0。
  const restoreOrderSamples = useCallback(() => {
    let restored = 0
    setData((d) => {
      const orderIds = new Set((d.orders || []).map((o) => o && o.sampleId).filter(Boolean))
      const samples = (d.samples || []).map((s) => {
        const cb = s.countsByAccount || {}
        const hasOrder = orderIds.has(s.id) || Object.values(cb).some((c) => (Number(c?.orderCount) || 0) > 0)
        if (!isArchivedSample(s) || !hasOrder) return s
        restored += 1
        const accounts = getAccounts(s)
        const execByAccount = { ...(s.execByAccount || {}) }
        const countsByAccount = { ...cb }
        const dismiss = {}
        for (const a of accounts) {
          const c = countsByAccount[a] || {}
          const pub = Number(c.publishCount) || 0
          execByAccount[a] = pub > 0 ? 'published' : null
          countsByAccount[a] = { ...c, publishesSinceLastOrder: 0 }
          dismiss[a] = true
        }
        const next = {
          ...s,
          status: 'shot',
          archived: false,
          execByAccount,
          countsByAccount,
          autoAbandoned: false,
          autoAbandonedByAccount: {},
          suggestAbandonedByAccount: {},
          abandonDismissedByAccount: dismiss,
          updatedAt: Date.now(),
        }
        next.status = recomputeTopStatus(next)
        return next
      })
      return { ...d, samples }
    })
    return restored
  }, [])

  // ── 独立出单台账 ──────────────────────────────────────
  const addOrder = useCallback((order) => {
    const now = Date.now()
    const newOrder = {
      id: uid(),
      name: (order.name || '').trim(),
      date: order.date || new Date().toISOString().slice(0, 10),
      account: order.account || '',
      sampleId: order.sampleId || '',
      productId: order.productId || '',
      qty: Number(order.qty) || 1,
      commissionPct: Number(order.commissionPct) || 0,
      remark: order.remark || '',
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => {
      const next = { ...d, orders: [newOrder, ...(d.orders || [])] }
      if (newOrder.sampleId) {
        next.samples = d.samples.map((sm) => {
          if (sm.id !== newOrder.sampleId) return sm
          const acc = newOrder.account
          const countsByAccount = { ...(sm.countsByAccount || {}) }
          const c = countsByAccount[acc]
            ? { ...countsByAccount[acc] }
            : { publishCount: Number(sm.publishCount) || 0, orderCount: 0, lastPublishAt: sm.lastPublishAt || '' }
          c.orderCount = (Number(c.orderCount) || 0) + 1
          c.lastOrderAt = newOrder.date
          c.publishesSinceLastOrder = 0
          countsByAccount[acc] = c
          const u = { ...sm, countsByAccount }
          u.orderCount = getAggregateCounts(u).orderCount
          u.status = recomputeTopStatus(u)
          return u
        })
      }
      return next
    })
    return newOrder.id
  }, [])

  const updateOrder = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      orders: (d.orders || []).map((o) => {
        if (o.id !== id) return o
        const next = { ...o, ...patch, updatedAt: Date.now() }
        if ('name' in patch) next.name = String(patch.name || '').trim()
        if ('qty' in patch) next.qty = Number(patch.qty) || 1
        if ('commissionPct' in patch) next.commissionPct = Number(patch.commissionPct) || 0
        return next
      }),
    }))
  }, [])

  const deleteOrder = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => {
      const target = (d.orders || []).find((o) => o.id === id)
      const next = { ...d, orders: (d.orders || []).filter((o) => o.id !== id) }
      if (target && target.sampleId) {
        next.samples = d.samples.map((sm) => {
          if (sm.id !== target.sampleId) return sm
          const acc = target.account
          const countsByAccount = { ...(sm.countsByAccount || {}) }
          if (countsByAccount[acc]) {
            countsByAccount[acc] = { ...countsByAccount[acc], orderCount: Math.max(0, (Number(countsByAccount[acc].orderCount) || 0) - 1) }
          }
          const u = { ...sm, countsByAccount }
          u.orderCount = getAggregateCounts(u).orderCount
          u.status = recomputeTopStatus(u)
          return u
        })
      }
      return next
    })
  }, [])

  // 由发布记录重算样品按账号统计（纯函数实现见模块级 recomputeSamplePublishPure）
  const recomputeSamplePublish = recomputeSamplePublishPure

  // 清理自动生成的发布计划：用户已停用自动生成，并要求把历史自动条目清掉。
  // 依据三处标记判定（auto 布尔 / autoKey / id 以 auto_ 开头），只要命中就删——
  // 之前只认 p.auto，遇到老数据（没有 auto 字段）就漏掉了（用户反馈「没删掉」）。
  // 手动建的计划没有这些标记，不会被删。
  useEffect(() => {
    setData((prev) => {
      const plans = prev.publishPlans || []
      const isAuto = (p) => !!p && (p.auto === true || !!p.autoKey || String(p.id || '').startsWith('auto_'))
      const next = plans.filter((p) => !isAuto(p))
      if (next.length === plans.length) return prev
      return { ...prev, publishPlans: next }
    })
  }, [data.publishPlans])

  // 启动时按发布记录重算一次样品统计（幂等）：修掉旧版本把「不属于该样品的账号」的
  // 发布记录算到样品全部账号头上的问题 —— 那会让「距上次发布」被顶新，提醒不触发。
  const statsFixedRef = useRef(false)
  useEffect(() => {
    if (statsFixedRef.current) return
    statsFixedRef.current = true
    setData((prev) => {
      const recs = prev.publishRecords || []
      if (!(prev.samples || []).length) return prev
      return { ...prev, samples: recomputeSamplePublish(prev.samples, recs) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addPublishRecord = useCallback((record) => {
    const now = Date.now()
    const newRec = {
      id: uid(),
      sampleId: record.sampleId || '',
      productId: record.productId || '',
      accounts: Array.isArray(record.accounts) ? record.accounts : [],
      publishDate: record.publishDate || new Date().toISOString().slice(0, 10),
      qty: recordQty(record.qty),
      createdAt: now,
    }
    setData((d) => {
      const next = { ...d, publishRecords: [newRec, ...(d.publishRecords || [])] }
      next.samples = recomputeSamplePublish(next.samples, next.publishRecords)
      // 添加了发布记录 → 对应账号自动置为「已发布」；已放弃的不自动改回，尊重用户/自动放弃的判断
      if (newRec.sampleId) {
        const sm = next.samples.find((x) => x.id === newRec.sampleId)
        if (sm) {
          const accounts = getAccounts(sm)
          const rawAccs = Array.isArray(newRec.accounts) ? newRec.accounts.map((a) => mapAccount(a)).filter(Boolean) : []
          const rAccs = rawAccs.filter((a) => accounts.includes(a))
          // 记录写的账号不属于这个样品 → 不动该样品任何账号的状态（与 recomputeSamplePublish 同口径）
          const targets = rAccs.length ? rAccs : (rawAccs.length ? [] : accounts)
          const execByAccount = { ...(sm.execByAccount || {}) }
          let changed = false
          for (const a of targets) {
            if (execByAccount[a] !== 'abandoned' && execByAccount[a] !== 'published') {
              execByAccount[a] = 'published'
              changed = true
            }
          }
          if (changed || sm.isShot !== true) {
            // 记了发布 → 样品必然拍过，isShot 一起补上，避免他处仍读到「未拍」
            const u = { ...sm, isShot: true, execByAccount }
            u.status = recomputeTopStatus(u)
            next.samples = next.samples.map((x) => (x.id === newRec.sampleId ? u : x))
          }
        }
      }
      return next
    })
    return newRec.id
  }, [])

  const deletePublishRecord = useCallback((id) => {
    setData((d) => {
      const next = { ...d, publishRecords: (d.publishRecords || []).filter((r) => r.id !== id) }
      next.samples = recomputeSamplePublish(next.samples, next.publishRecords)
      return next
    })
  }, [])

  // 修改发布记录（目前用于改发布日期）。改完同样重算样品的发布统计，
  // 因为「最近发布日期」是样品上冗余出来的字段。
  const updatePublishRecord = useCallback((id, patch) => {
    setData((d) => {
      const next = {
        ...d,
        publishRecords: (d.publishRecords || []).map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }
      next.samples = recomputeSamplePublish(next.samples, next.publishRecords)
      return next
    })
  }, [])

  const addTransaction = useCallback((tx) => {
    const now = Date.now()
    const newTx = {
      id: uid(),
      type: tx.type || 'income',
      category: tx.category || '',
      account: tx.account || '',
      amount: Number(tx.amount) || 0,
      date: tx.date || new Date().toISOString().slice(0, 10),
      remark: tx.remark || '',
      // 收款状态（仅收入有意义）：income 默认已收款
      received: tx.received !== undefined ? !!tx.received : (tx.type === 'income'),
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, transactions: [newTx, ...d.transactions] }))
    return newTx.id
  }, [])

  const deleteTransaction = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, transactions: d.transactions.filter((t) => t.id !== id) }))
  }, [])

  const updateTransaction = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      transactions: d.transactions.map((t) => {
        if (t.id !== id) return t
        const next = { ...t, ...patch, updatedAt: Date.now() }
        if ('amount' in patch) next.amount = Number(patch.amount) || 0
        return next
      }),
    }))
  }, [])

  const addSensitiveWord = useCallback((word) => {
    const w = (word || '').trim()
    if (!w) return
    clearDelete('blogger_workbench_data_v1', w)
    setWordTime(w, Date.now())
    setData((d) =>
      d.sensitiveWords.includes(w)
        ? d
        : { ...d, sensitiveWords: [...d.sensitiveWords, w] }
    )
  }, [])

  const deleteSensitiveWord = useCallback((word) => {
    recordDelete('blogger_workbench_data_v1', word)
    setData((d) => ({ ...d, sensitiveWords: d.sensitiveWords.filter((w) => w !== word) }))
  }, [])

  // ── 追剧模块 ──
  const addDrama = useCallback((drama) => {
    const now = Date.now()
    const newDrama = {
      id: uid(),
      name: String(drama.name || '').trim(),
      year: drama.year || '',
      cast: drama.cast || '',
      status: drama.status || 'want',  // want=想看 / watching=在追 / done=已看完 / dropped=弃剧
      remark: drama.remark || '',
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, dramas: [newDrama, ...(d.dramas || [])] }))
    return newDrama.id
  }, [])

  const updateDrama = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      dramas: (d.dramas || []).map((dr) =>
        dr.id === id ? { ...dr, ...patch, updatedAt: Date.now() } : dr
      ),
    }))
  }, [])

  const deleteDrama = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, dramas: (d.dramas || []).filter((dr) => dr.id !== id) }))
  }, [])

  // ── 待办事项：独立于每日计划的待办池，due 可为空（表示无截止日期）
  const addTodo = useCallback((todo) => {
    const now = Date.now()
    const newTodo = {
      id: uid(),
      title: String(todo.title || '').trim(),
      done: !!todo.done,
      due: todo.due || '',  // '' = 无截止日期
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, todos: [newTodo, ...(d.todos || [])] }))
    return newTodo.id
  }, [])

  const updateTodo = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      todos: (d.todos || []).map((t) =>
        t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t
      ),
    }))
  }, [])

  const deleteTodo = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, todos: (d.todos || []).filter((t) => t.id !== id) }))
  }, [])

  // ── 待投流 ──────────────────────────────────────────────
  const addAdQueue = useCallback((entry) => {
    const now = Date.now()
    const newEntry = {
      id: uid(),
      sampleId: entry.sampleId || '',
      name: String(entry.name || '').trim(),
      account: entry.account || '',
      publishDate: entry.publishDate || '',
      status: entry.status || '未投流',
      note: entry.note || '',
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, adQueue: [newEntry, ...(d.adQueue || [])] }))
    return newEntry.id
  }, [])

  const updateAdQueue = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      adQueue: (d.adQueue || []).map((a) =>
        a.id === id ? { ...a, ...patch, updatedAt: Date.now() } : a
      ),
    }))
  }, [])

  const deleteAdQueue = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, adQueue: (d.adQueue || []).filter((a) => a.id !== id) }))
  }, [])

  // ── 发布计划（总览卡片：产品 / 账号 / 数量 / 时间）──────────
  const addPublishPlan = useCallback((entry) => {
    const now = Date.now()
    const newEntry = {
      id: uid(),
      name: String(entry.name || '').trim(),
      account: entry.account || '',
      // 关联的样品 ID（从样品发起新建计划时带上）：样品改名后仍能对上，
      // 老数据没有这个字段，回退按名称匹配
      sampleId: entry.sampleId || '',
      qty: Number(entry.qty) > 0 ? Number(entry.qty) : 1,
      planDate: entry.planDate || '',
      note: entry.note || '',
      createdAt: now,
      updatedAt: now,
    }
    setData((d) => ({ ...d, publishPlans: [newEntry, ...(d.publishPlans || [])] }))
    return newEntry.id
  }, [])

  const updatePublishPlan = useCallback((id, patch) => {
    setData((d) => ({
      ...d,
      publishPlans: (d.publishPlans || []).map((p) =>
        p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p
      ),
    }))
  }, [])

  const deletePublishPlan = useCallback((id) => {
    recordDelete('blogger_workbench_data_v1', id)
    setData((d) => ({ ...d, publishPlans: (d.publishPlans || []).filter((p) => p.id !== id) }))
  }, [])

  const updateSettings = useCallback((patch) => {
    setData((d) => ({ ...d, settings: { ...(d.settings || {}), ...patch } }))
  }, [])

  // 同步引擎合并结果应用到本机（主数据模块）
  const applySyncResult = useCallback((mergedMain) => {
    if (!mergedMain) return
    setData((d) => {
      const next = {
        products: mergedMain.products ?? d.products,
        samples: mergedMain.samples ?? d.samples,
        orders: mergedMain.orders ?? d.orders,
        transactions: mergedMain.transactions ?? d.transactions,
        savingsData: mergedMain.savingsData ?? d.savingsData,
        sensitiveWords: mergedMain.sensitiveWords ?? d.sensitiveWords,
        publishRecords: mergedMain.publishRecords ?? d.publishRecords,
        dramas: mergedMain.dramas ?? d.dramas,
        todos: mergedMain.todos ?? d.todos,
        adQueue: mergedMain.adQueue ?? d.adQueue,
        publishPlans: mergedMain.publishPlans ?? d.publishPlans,
      }
      // 同步是「按 id 取并集」，云端残留的重复条目会把本地已删掉的再拉回来。
      // 这里在写入本地前再兜一次底，保证合并结果里同一产品下不出现重复内容。
      try { next.products = dedupeProducts(next.products) } catch (e) {}
      // 同步回来的数据可能缺 id 或 id 重复，这里再修一遍，否则点「用过」会误标记多条
      try {
        next.products = (next.products || []).map((p) => {
          const seen = new Set()
          return {
            ...p,
            copies: (p.copies || []).map((c) => {
              let id = c.id || uid()
              while (seen.has(id)) id = uid()
              seen.add(id)
              return c.id === id ? c : { ...c, id }
            }),
          }
        })
      } catch(e) { console.warn('[applySyncResult] 修复文案ID失败:', e) }
      // 文案标题已废弃：同步合并回来的数据也统一去掉 title
      next.products = stripCopyTitles(next.products)
      // 同步是「按 id 各自取并集」：新发布记录并进来时，样品上缓存的发布影子计数
      // （countsByAccount.publishCount）可能还是旧的。这里用合并后的发布记录重算一遍
      // 样品统计，保证样品列表「发布」数与发布详情弹窗（按记录 qty 实时求和）一致。
      try {
        next.samples = recomputeSamplePublish(next.samples, next.publishRecords)
      } catch (e) { console.warn('[applySyncResult] 重算样品发布统计失败:', e) }
      // applySyncResult 写的是「刚从云端合并回来的结果」，不是用户改动，
      // 不能标脏（否则每次同步完都留一个脏标记，下次打开又要重跑）
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch (e) {}
      return next
    })
  }, [])

  const toggleHiddenAccount = useCallback((a) => {
    setData((d) => {
      const hidden = Array.isArray(d.hiddenAccounts) ? [...d.hiddenAccounts] : []
      const i = hidden.indexOf(a)
      if (i >= 0) hidden.splice(i, 1)
      else hidden.push(a)
      return { ...d, hiddenAccounts: hidden }
    })
  }, [])

  // 一次性设置要打码的账号（用户要求「不用选择账号，默认全部打码」）
  const setHiddenAccounts = useCallback((list) => {
    setData((d) => ({ ...d, hiddenAccounts: Array.isArray(list) ? [...list] : [] }))
  }, [])

  // ── 自动云同步（用户反馈：手机端点开出单记录只有到 11/26 的旧数据，要手动点同步才更新）
  // 原因：以前只有「删除记录」才会自动同步，新记的出单/发布一直留在本机，从不上云 → 另一台设备永远拉不到。
  // 现在两端都自动：
  //   1) 进页面静默拉一次（read-merge-write 按 id 取并集，不覆盖任何一端）；
  //   2) 本地数据改动后防抖 12 秒自动推一次。
  const autoSyncBusyRef = useRef(false)
  const autoSyncMuteRef = useRef(false)      // applySyncResult 引起的 data 变化，不要再推回去
  const autoSyncPulledRef = useRef(false)
  const autoSyncFirstRef = useRef(true)
  const autoSyncTimerRef = useRef(null)

  useEffect(() => {
    if (autoSyncPulledRef.current) return
    autoSyncPulledRef.current = true
    const token = getStoredToken()
    if (!token) return
    let last = 0
    try { last = new Date(localStorage.getItem(LAST_SYNC_KEY) || 0).getTime() || 0 } catch (e) {}
    if (Date.now() - last < 60e3) return   // 一分钟内刚同步过就不重复拉
    const timer = setTimeout(async () => {
      if (autoSyncBusyRef.current) return
      autoSyncBusyRef.current = true
      try {
        const result = await syncAll(token, localStorage.getItem(GIST_ID_KEY))
        if (result.gistId) localStorage.setItem(GIST_ID_KEY, result.gistId)
        try { localStorage.removeItem('auto_sync_error') } catch (_) {}
        const merged = result.merged && result.merged['blogger_workbench_data_v1']
        // skipped：云端和本机都没变化，syncAll 直接返回了本机数据，不用再整组替换 products
        if (merged && !result.skipped) {
          autoSyncMuteRef.current = true
          applySyncResult(merged)
        }
      } catch (e) {
        console.warn('[autoSync] 拉取失败（不影响本地使用）:', e.message)
        // 失败原因留给「更多 → 备份与同步」显示，否则用户只会觉得「数据没同步」却查不到原因
        try { localStorage.setItem('auto_sync_error', JSON.stringify({ at: Date.now(), msg: String(e.message || e) })) } catch (_) {}
      } finally {
        autoSyncBusyRef.current = false
      }
    }, 1200)
    return () => clearTimeout(timer)
  }, [applySyncResult])

  useEffect(() => {
    if (autoSyncFirstRef.current) { autoSyncFirstRef.current = false; return }
    if (autoSyncMuteRef.current) { autoSyncMuteRef.current = false; return }
    const token = getStoredToken()
    if (!token) return
    clearTimeout(autoSyncTimerRef.current)
    autoSyncTimerRef.current = setTimeout(async () => {
      if (autoSyncBusyRef.current) return
      autoSyncBusyRef.current = true
      try {
        const result = await syncAll(token, localStorage.getItem(GIST_ID_KEY))
        if (result.gistId) localStorage.setItem(GIST_ID_KEY, result.gistId)
      } catch (e) {
        console.warn('[autoSync] 上传失败（稍后手动同步即可）:', e.message)
        try { localStorage.setItem('auto_sync_error', JSON.stringify({ at: Date.now(), msg: String(e.message || e) })) } catch (_) {}
      } finally {
        autoSyncBusyRef.current = false
      }
    }, 12000)
    return () => clearTimeout(autoSyncTimerRef.current)
  }, [data])

  // 独立 localStorage 模块（不在 data 里的 key）改完后主动推一次云端：
  // 这些 key 不在 data 里，不会触发上面基于 data 的自动同步，否则手机上填的收入永远上不了云。
  useEffect(() => {
    let timer = null
    const poke = () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        const token = getStoredToken()
        if (!token) return
        if (autoSyncBusyRef.current) return
        autoSyncBusyRef.current = true
        try {
          const result = await syncAll(token, localStorage.getItem(GIST_ID_KEY))
          if (result.gistId) localStorage.setItem(GIST_ID_KEY, result.gistId)
          const merged = result.merged && result.merged['blogger_workbench_data_v1']
          if (merged && !result.skipped) {
            autoSyncMuteRef.current = true
            applySyncResult(merged)
          }
        } catch (e) {
          console.warn('[autoSync] 独立模块上传失败:', e.message)
        } finally {
          autoSyncBusyRef.current = false
        }
      }, 2000)
    }
    window.addEventListener('twb-sync-poke', poke)
    return () => { clearTimeout(timer); window.removeEventListener('twb-sync-poke', poke) }
  }, [applySyncResult])

  // 产品各自独立：每个产品读取自己存的 copies/topics
  const viewProducts = (data.products || []).map((p) => ({ ...p }))

  const value = {
    ...data,
    loading,
    products: viewProducts,
    toggleHiddenAccount,
    setHiddenAccounts,
    addProduct, deleteProduct, updateProduct, reorderProducts, reorderSamples,
    addCopy, deleteCopy, updateCopy, addCopies, clearCopies, renameProductTopic, setProductTopics,
    addSample, deleteSample, updateSample, setAccountExec, setSampleLogistics, restoreSample, restoreOrderSamples,
    addOrder, updateOrder, deleteOrder,
    addPublishRecord, deletePublishRecord, updatePublishRecord,
    addTransaction, deleteTransaction, updateTransaction,
    addSensitiveWord, deleteSensitiveWord,
    addDrama, updateDrama, deleteDrama,
    addTodo, updateTodo, deleteTodo,
    addAdQueue, updateAdQueue, deleteAdQueue,
    addPublishPlan, updatePublishPlan, deletePublishPlan,
    getSavings, updateSavings, setSavings, updateSettings,
    applySyncResult,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
