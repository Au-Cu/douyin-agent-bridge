const DAY = 86400000;
const subjects = {
  '界面与交互设计': /交互设计|界面设计|用户体验|UI设计|UX设计/i,
  '摄影': /摄影|相机|镜头评测/,
  '美食烹饪': /美食|菜谱|烹饪|下厨/,
  '旅行': /旅行|旅游|景点|徒步路线/,
  '跑步': /跑步|马拉松|跑鞋/,
  '音乐': /吉他|钢琴|乐理|音乐/,
  '编程': /编程|程序开发|JavaScript|Python/i,
  '绘画': /绘画|水彩|插画|素描/,
  '园艺': /园艺|养花|盆栽/,
  '宠物': /宠物|猫咪|狗狗/,
  '游戏': /游戏攻略|游戏实况|游戏评测/,
  '手工制作': /手工制作|折纸|木工|编织/,
};

export class GroupInterests {
  constructor(store) {
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS group_interest_samples (
        account TEXT, peer TEXT, member TEXT, video TEXT, topic TEXT, observed INTEGER,
        PRIMARY KEY(account,peer,member,video,topic));
      CREATE TABLE IF NOT EXISTS group_interest_runs (
        account TEXT, peer TEXT, attempted INTEGER,
        PRIMARY KEY(account,peer));
      CREATE TABLE IF NOT EXISTS group_interest_shares (
        account TEXT, peer TEXT, video TEXT, topic TEXT, shared INTEGER,
        PRIMARY KEY(account,peer,video));
    `);
  }

  observe(chat, messages, now = Date.now()) {
    if (!chat.videoRecommendations || chat.type !== 'group' || !chat.selfUid) return;
    const insert = this.db.prepare('INSERT OR IGNORE INTO group_interest_samples VALUES (?,?,?,?,?,?)');
    this.db.prepare('DELETE FROM group_interest_samples WHERE observed<?').run(now - 90 * DAY);
    for (const message of messages) {
      if (message.direction !== 'in' || message.conversation !== chat.chatKey ||
          !/^\d+$/.test(message.sender || '') || message.sender === chat.selfUid ||
          message.kind !== 'video' || !/^\d{12,24}$/.test(message.awemeId || '') ||
          !(message.created >= chat.videoRecommendationsSince && message.created <= now)) continue;
      for (const [topic, pattern] of Object.entries(subjects)) {
        if (pattern.test(String(message.title || '').slice(0,800))) {
          insert.run(chat.selfUid, chat.chatKey, message.sender, message.awemeId, topic, message.created);
        }
      }
    }
  }

  nextTopic(chat, now = Date.now()) {
    const {selfUid, chatKey} = chat;
    const prior = this.db.prepare('SELECT attempted FROM group_interest_runs WHERE account=? AND peer=?').get(selfUid,chatKey);
    if (prior && now - prior.attempted < DAY) return;
    return this.db.prepare(`SELECT s.topic,COUNT(*) samples FROM group_interest_samples s
      WHERE s.account=? AND s.peer=? AND s.observed>=?
      GROUP BY s.member,s.topic HAVING COUNT(*)>=3
      ORDER BY COALESCE((SELECT MAX(shared) FROM group_interest_shares r
        WHERE r.account=s.account AND r.peer=s.peer AND r.topic=s.topic),0), samples DESC,s.topic
      LIMIT 1`).get(selfUid,chatKey,Math.max(chat.videoRecommendationsSince, now-90*DAY))?.topic;
  }

  reserve(chat, now = Date.now()) {
    this.db.prepare('INSERT OR REPLACE INTO group_interest_runs VALUES (?,?,?)').run(chat.selfUid,chat.chatKey,now);
  }

  enqueue(store, chat, topic, output) {
    const video = String(output || '').trim().match(/^https:\/\/www\.douyin\.com\/video\/(\d{12,24})$/)?.[1];
    if (!video) return;
    const known = this.db.prepare('SELECT 1 FROM group_interest_samples WHERE account=? AND peer=? AND video=?').get(chat.selfUid,chat.chatKey,video);
    if (known) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const added = this.db.prepare('INSERT OR IGNORE INTO group_interest_shares VALUES (?,?,?,?,?)')
        .run(chat.selfUid,chat.chatKey,video,topic,Date.now()).changes;
      if (added) store.enqueueReply(chat.chatKey, '今日视频推荐 · '+topic+'\nhttps://www.douyin.com/video/'+video, {
        payload:{chatbot:true,chatRevision:chat.revision,plainText:true,groupRecommendation:true,recommendationsSince:chat.videoRecommendationsSince},
      });
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
