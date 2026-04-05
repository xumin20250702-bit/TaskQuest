/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, Component, ErrorInfo, ReactNode } from 'react';
import { 
  Plus, 
  CheckCircle2, 
  XCircle, 
  Trophy, 
  Coins, 
  AlertCircle, 
  Trash2, 
  Calendar,
  Zap,
  TrendingUp,
  ShoppingBag,
  LogIn,
  LogOut,
  Loader2,
  Share2,
  Book,
  Gamepad2,
  Gift,
  Coffee,
  Tent,
  Smile,
  Tv,
  Candy,
  ToyBrick,
  Utensils
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  onSnapshot,
  handleFirestoreError,
  OperationType,
  User,
  limit
} from './firebase';
import { GoogleGenAI } from "@google/genai";

// --- Types ---

type TaskStatus = 'pending' | 'completed' | 'failed';

interface Task {
  id: string;
  title: string;
  description: string;
  points: number;
  penalty: number;
  status: TaskStatus;
  createdAt: number;
  dueDate?: string;
  uid: string;
}

interface UserStats {
  totalPoints: number;
  level: number;
  tasksCompleted: number;
  tasksFailed: number;
  streak: number;
}

interface LeaderboardEntry {
  id: string;
  displayName: string;
  photoURL: string;
  totalPoints: number;
  level: number;
}

interface Reward {
  id: string;
  title: string;
  cost: number;
  icon: React.ReactNode;
}

// --- Constants ---

const INITIAL_STATS: UserStats = {
  totalPoints: 0,
  level: 1,
  tasksCompleted: 0,
  tasksFailed: 0,
  streak: 0,
};

const REWARDS: Reward[] = [
  { id: '1', title: '兑换一个棒棒糖', cost: 20, icon: <Candy className="w-4 h-4" /> },
  { id: '2', title: '看30分钟动画片', cost: 100, icon: <Tv className="w-4 h-4" /> },
  { id: '3', title: '20分钟游戏时间', cost: 150, icon: <Gamepad2 className="w-4 h-4" /> },
  { id: '4', title: '吃一顿大餐', cost: 200, icon: <Utensils className="w-4 h-4" /> },
  { id: '5', title: '购买一本喜欢的书', cost: 300, icon: <Book className="w-4 h-4" /> },
  { id: '6', title: '购买一个玩具', cost: 400, icon: <ToyBrick className="w-4 h-4" /> },
  { id: '7', title: '兑换一套精美文具', cost: 500, icon: <Gift className="w-4 h-4" /> },
  { id: '8', title: '周末去游乐园/看电影', cost: 1500, icon: <Tent className="w-4 h-4" /> },
];

// --- Error Boundary ---

// --- Main App Component ---

function TaskQuest() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<UserStats>(INITIAL_STATS);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [newTask, setNewTask] = useState({ title: '', description: '', points: 10, penalty: 5, dueDate: '' });
  const [showRewardToast, setShowRewardToast] = useState<{show: boolean, msg: string, type: 'success' | 'error'}>({ show: false, msg: '', type: 'success' });
  const [aiLoading, setAiLoading] = useState(false);

  // --- Authentication ---

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
      if (!currentUser) {
        setTasks([]);
        setStats(INITIAL_STATS);
        setDataLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const login = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Login failed:", error);
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  // --- Real-time Data Sync ---

  useEffect(() => {
    if (!user) return;

    setDataLoading(true);

    // Sync Stats
    const statsRef = doc(db, `users/${user.uid}/stats/current`);
    const unsubscribeStats = onSnapshot(statsRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data() as UserStats;
        setStats(data);
        // Sync to public leaderboard
        const lbRef = doc(db, `leaderboard/${user.uid}`);
        setDoc(lbRef, {
          displayName: user.displayName || '神秘冒险者',
          photoURL: user.photoURL || '',
          totalPoints: data.totalPoints,
          level: data.level,
          updatedAt: Date.now()
        }, { merge: true });
      } else {
        // Initialize stats if not exist
        setDoc(statsRef, INITIAL_STATS).catch(err => handleFirestoreError(err, OperationType.CREATE, statsRef.path));
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, statsRef.path));

    // Sync Tasks
    const tasksRef = collection(db, `users/${user.uid}/tasks`);
    const q = query(tasksRef, orderBy('createdAt', 'desc'));
    const unsubscribeTasks = onSnapshot(q, (snapshot) => {
      const taskList: Task[] = [];
      snapshot.forEach((doc) => {
        taskList.push({ id: doc.id, ...doc.data() } as Task);
      });
      setTasks(taskList);
      setDataLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.GET, tasksRef.path));

    // Sync Leaderboard
    const lbRef = collection(db, 'leaderboard');
    const lbQuery = query(lbRef, orderBy('totalPoints', 'desc'), limit(10));
    const unsubscribeLB = onSnapshot(lbQuery, (snapshot) => {
      const lbList: LeaderboardEntry[] = [];
      snapshot.forEach((doc) => {
        lbList.push({ id: doc.id, ...doc.data() } as LeaderboardEntry);
      });
      setLeaderboard(lbList);
    });

    return () => {
      unsubscribeStats();
      unsubscribeTasks();
      unsubscribeLB();
    };
  }, [user]);

  // --- AI Coach Logic ---

  const askAiCoach = async () => {
    if (!user) return;
    setAiLoading(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `你是一个游戏化任务管理工具的“AI冒险教练”。
        当前用户的等级是 ${stats.level}，积分为 ${stats.totalPoints}。
        当前待办任务有：${activeTasks.map(t => t.title).join(', ')}。
        请给用户写一段简短、热血、幽默的鼓励话语（50字以内），并建议一个今天可以挑战的小任务（包括任务名和建议积分值）。
        请以 JSON 格式返回，格式如下：{"message": "鼓励语", "suggestedTask": {"title": "任务名", "points": 20}}`,
        config: { responseMimeType: "application/json" }
      });
      
      const result = JSON.parse(response.text);
      triggerToast(result.message, 'success');
      setNewTask({ ...newTask, title: result.suggestedTask.title, points: result.suggestedTask.points });
      setIsAddingTask(true);
    } catch (error) {
      console.error("AI Coach error:", error);
      triggerToast("教练正在休息，请稍后再试", "error");
    } finally {
      setAiLoading(false);
    }
  };

  // --- Logic ---

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTask.title.trim()) return;

    const taskId = crypto.randomUUID();
    const taskData = {
      title: newTask.title,
      description: newTask.description,
      points: Number(newTask.points),
      penalty: Number(newTask.penalty),
      status: 'pending' as TaskStatus,
      createdAt: Date.now(),
      dueDate: newTask.dueDate,
      uid: user.uid,
    };

    const taskRef = doc(db, `users/${user.uid}/tasks/${taskId}`);
    try {
      await setDoc(taskRef, taskData);
      setNewTask({ title: '', description: '', points: 10, penalty: 5, dueDate: '' });
      setIsAddingTask(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, taskRef.path);
    }
  };

  const completeTask = async (id: string) => {
    if (!user) return;
    const task = tasks.find(t => t.id === id);
    if (!task || task.status !== 'pending') return;

    const taskRef = doc(db, `users/${user.uid}/tasks/${id}`);
    const statsRef = doc(db, `users/${user.uid}/stats/current`);

    try {
      await updateDoc(taskRef, { status: 'completed' });
      
      const newPoints = stats.totalPoints + task.points;
      const newLevel = Math.floor(newPoints / 100) + 1;
      
      await updateDoc(statsRef, {
        totalPoints: newPoints,
        level: newLevel,
        tasksCompleted: stats.tasksCompleted + 1,
        streak: stats.streak + 1,
      });

      triggerToast(`任务完成！获得 ${task.points} 积分`, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, taskRef.path);
    }
  };

  const failTask = async (id: string) => {
    if (!user) return;
    const task = tasks.find(t => t.id === id);
    if (!task || task.status !== 'pending') return;

    const taskRef = doc(db, `users/${user.uid}/tasks/${id}`);
    const statsRef = doc(db, `users/${user.uid}/stats/current`);

    try {
      await updateDoc(taskRef, { status: 'failed' });
      
      await updateDoc(statsRef, {
        totalPoints: Math.max(0, stats.totalPoints - task.penalty),
        tasksFailed: stats.tasksFailed + 1,
        streak: 0,
      });

      triggerToast(`任务失败。扣除 ${task.penalty} 积分`, 'error');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, taskRef.path);
    }
  };

  const deleteTask = async (id: string) => {
    if (!user) return;
    const taskRef = doc(db, `users/${user.uid}/tasks/${id}`);
    try {
      await deleteDoc(taskRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, taskRef.path);
    }
  };

  const redeemReward = async (reward: Reward) => {
    if (!user || stats.totalPoints < reward.cost) {
      triggerToast('积分不足！', 'error');
      return;
    }

    const statsRef = doc(db, `users/${user.uid}/stats/current`);
    try {
      await updateDoc(statsRef, {
        totalPoints: stats.totalPoints - reward.cost,
      });
      triggerToast(`已兑换：${reward.title}`, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, statsRef.path);
    }
  };

  const triggerToast = (msg: string, type: 'success' | 'error') => {
    setShowRewardToast({ show: true, msg, type });
    setTimeout(() => setShowRewardToast({ show: false, msg: '', type: 'success' }), 3000);
  };

  const copyInviteLink = () => {
    const shareUrl = window.location.origin;
    const message = `⚔️ 我正在 TaskQuest 进行冒险！\n🔥 目前等级：Lv.${stats.level}\n💰 累计积分：${stats.totalPoints}\n🚀 快来加入我的战队，一起挑战任务吧！\n🔗 链接：${shareUrl}`;
    
    navigator.clipboard.writeText(message).then(() => {
      triggerToast('邀请语已复制到剪贴板！', 'success');
    }).catch(() => {
      triggerToast('复制失败，请手动分享链接', 'error');
    });
  };

  // --- Render Helpers ---

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white p-10 rounded-[2.5rem] shadow-2xl border border-slate-200 text-center space-y-8"
        >
          <div className="bg-indigo-600 w-20 h-20 rounded-3xl flex items-center justify-center mx-auto shadow-xl shadow-indigo-200">
            <Trophy className="w-10 h-10 text-white" />
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-black tracking-tight text-slate-900">TaskQuest</h1>
            <p className="text-slate-500 font-medium">开启你的积分任务冒险，跨设备同步你的成就。</p>
          </div>
          <button 
            onClick={login}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-3 transition-all shadow-lg shadow-indigo-100 active:scale-[0.98]"
          >
            <LogIn className="w-5 h-5" />
            使用 Google 账号登录
          </button>
        </motion.div>
      </div>
    );
  }

  const activeTasks = tasks.filter(t => t.status === 'pending');
  const historyTasks = tasks.filter(t => t.status !== 'pending');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans pb-20">
      {/* Header / Stats Bar */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-md border-b border-slate-200 px-4 py-4 shadow-sm">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600 p-2 rounded-xl text-white shadow-indigo-200 shadow-lg">
              <Trophy className="w-6 h-6" />
            </div>
            <div className="hidden sm:block">
              <h1 className="font-bold text-xl tracking-tight">TaskQuest</h1>
              <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Level {stats.level} Adventurer</p>
            </div>
          </div>
          
          <div className="flex items-center gap-4 sm:gap-8">
            <button 
              onClick={copyInviteLink}
              className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all flex items-center gap-2"
              title="邀请战友"
            >
              <Share2 className="w-5 h-5" />
              <span className="hidden md:inline text-sm font-bold">邀请战友</span>
            </button>
            <button 
              onClick={() => setShowLeaderboard(!showLeaderboard)}
              className={`p-2 rounded-xl transition-all ${showLeaderboard ? 'bg-indigo-100 text-indigo-600' : 'text-slate-400 hover:bg-slate-100'}`}
              title="排行榜"
            >
              <TrendingUp className="w-5 h-5" />
            </button>
            <div className="flex flex-col items-end">
              <div className="flex items-center gap-1.5 text-amber-500 font-bold text-lg">
                <Coins className="w-5 h-5" />
                <span>{stats.totalPoints}</span>
              </div>
              <span className="text-[10px] text-slate-400 font-bold uppercase">Points</span>
            </div>
            <div className="flex flex-col items-end">
              <div className="flex items-center gap-1.5 text-rose-500 font-bold text-lg">
                <Zap className="w-5 h-5" />
                <span>{stats.streak}</span>
              </div>
              <span className="text-[10px] text-slate-400 font-bold uppercase">Streak</span>
            </div>
            <button 
              onClick={logout}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
              title="退出登录"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-10">
        
        {/* Leaderboard Section */}
        <AnimatePresence>
          {showLeaderboard && (
            <motion.section 
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-sm">
                <h2 className="font-bold text-lg flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500" />
                  全球冒险者榜单 (Top 10)
                </h2>
                <div className="space-y-2">
                  {leaderboard.map((entry, index) => (
                    <div key={entry.id} className={`flex items-center justify-between p-3 rounded-xl ${entry.id === user.uid ? 'bg-indigo-50 border border-indigo-100' : 'bg-slate-50'}`}>
                      <div className="flex items-center gap-3">
                        <span className="font-black text-slate-300 w-4">{index + 1}</span>
                        <img src={entry.photoURL} alt="" className="w-8 h-8 rounded-full border border-white shadow-sm" referrerPolicy="no-referrer" />
                        <span className="font-bold text-sm truncate max-w-[120px]">{entry.displayName}</span>
                        <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-slate-200 font-bold text-slate-500">Lv.{entry.level}</span>
                      </div>
                      <div className="flex items-center gap-1 text-amber-600 font-bold text-sm">
                        <Coins className="w-4 h-4" />
                        {entry.totalPoints}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* AI Coach Card */}
        <section>
          <div className="bg-gradient-to-br from-indigo-600 to-violet-700 rounded-3xl p-6 text-white shadow-xl shadow-indigo-100 relative overflow-hidden group">
            <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="space-y-2 text-center md:text-left">
                <h2 className="text-2xl font-black tracking-tight">AI 冒险教练</h2>
                <p className="text-indigo-100 font-medium max-w-md">让 Gemini 为你拆解任务，提供源源不断的动力！</p>
              </div>
              <button 
                onClick={askAiCoach}
                disabled={aiLoading}
                className="bg-white text-indigo-600 px-8 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-indigo-50 transition-all shadow-lg active:scale-95 disabled:opacity-50"
              >
                {aiLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5 fill-current" />}
                {aiLoading ? "正在思考..." : "获取今日建议"}
              </button>
            </div>
            {/* Decorative background elements */}
            <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-white/10 rounded-full blur-3xl group-hover:scale-150 transition-transform duration-700"></div>
            <div className="absolute -left-10 -top-10 w-40 h-40 bg-indigo-400/20 rounded-full blur-3xl"></div>
          </div>
        </section>

        {/* Stats Overview */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="bg-emerald-50 p-3 rounded-full text-emerald-600">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-2xl font-bold">{stats.tasksCompleted}</p>
              <p className="text-sm text-slate-500">已完成任务</p>
            </div>
          </div>
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="bg-rose-50 p-3 rounded-full text-rose-600">
              <XCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-2xl font-bold">{stats.tasksFailed}</p>
              <p className="text-sm text-slate-500">未达成任务</p>
            </div>
          </div>
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="bg-indigo-50 p-3 rounded-full text-indigo-600">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <p className="text-2xl font-bold">
                {tasks.length > 0 ? Math.round((stats.tasksCompleted / tasks.length) * 100) : 0}%
              </p>
              <p className="text-sm text-slate-500">成功率</p>
            </div>
          </div>
        </section>

        {/* Active Tasks */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold flex items-center gap-2 text-slate-800">
              <AlertCircle className="w-5 h-5 text-indigo-600" />
              当前任务 ({activeTasks.length})
            </h2>
            <button 
              onClick={() => setIsAddingTask(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all shadow-md active:scale-95"
            >
              <Plus className="w-4 h-4" />
              发布新任务
            </button>
          </div>

          {dataLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 text-slate-300 animate-spin" />
            </div>
          ) : (
            <AnimatePresence mode="popLayout">
              {activeTasks.length === 0 ? (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center"
                >
                  <p className="text-slate-400 font-medium">目前没有待办任务，休息一下吧！</p>
                </motion.div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {activeTasks.map((task) => (
                    <motion.div
                      key={task.id}
                      layout
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm group hover:border-indigo-200 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="flex-1 space-y-1">
                          <h3 className="font-bold text-slate-800">{task.title}</h3>
                          {task.description && <p className="text-sm text-slate-500 line-clamp-2">{task.description}</p>}
                          <div className="flex flex-wrap items-center gap-3 pt-2">
                            <div className="flex items-center gap-1 text-emerald-600 font-bold text-[10px] sm:text-xs bg-emerald-50 px-2 py-1 rounded-lg">
                              <Plus className="w-3 h-3" />
                              {task.points} 奖励
                            </div>
                            <div className="flex items-center gap-1 text-rose-600 font-bold text-[10px] sm:text-xs bg-rose-50 px-2 py-1 rounded-lg">
                              <XCircle className="w-3 h-3" />
                              {task.penalty} 惩罚
                            </div>
                            {task.dueDate && (
                              <div className="flex items-center gap-1 text-slate-500 font-bold text-[10px] sm:text-xs bg-slate-100 px-2 py-1 rounded-lg">
                                <Calendar className="w-3 h-3" />
                                {task.dueDate}
                              </div>
                            )}
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-2 self-end sm:self-start">
                          <button 
                            onClick={() => completeTask(task.id)}
                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-xl transition-colors"
                            title="完成"
                          >
                            <CheckCircle2 className="w-7 h-7" />
                          </button>
                          <button 
                            onClick={() => failTask(task.id)}
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                            title="失败"
                          >
                            <XCircle className="w-7 h-7" />
                          </button>
                          <button 
                            onClick={() => deleteTask(task.id)}
                            className="p-2 text-slate-300 hover:text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
                            title="删除"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </AnimatePresence>
          )}
        </section>

        {/* Reward Shop */}
        <section className="space-y-4">
          <h2 className="text-lg font-bold flex items-center gap-2 text-slate-800">
            <ShoppingBag className="w-5 h-5 text-amber-500" />
            积分商店
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {REWARDS.map((reward) => (
              <button
                key={reward.id}
                onClick={() => redeemReward(reward)}
                disabled={stats.totalPoints < reward.cost}
                className={`p-4 rounded-2xl border text-left transition-all group ${
                  stats.totalPoints >= reward.cost 
                  ? 'bg-white border-slate-200 hover:border-amber-300 hover:shadow-md cursor-pointer' 
                  : 'bg-slate-50 border-slate-100 opacity-60 cursor-not-allowed'
                }`}
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${
                  stats.totalPoints >= reward.cost ? 'bg-amber-100 text-amber-600' : 'bg-slate-200 text-slate-400'
                }`}>
                  {reward.icon}
                </div>
                <h4 className="font-bold text-sm mb-1 line-clamp-1">{reward.title}</h4>
                <div className="flex items-center gap-1 text-amber-600 font-bold text-xs">
                  <Coins className="w-3 h-3" />
                  {reward.cost}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* History */}
        {historyTasks.length > 0 && (
          <section className="space-y-4 opacity-70">
            <h2 className="text-lg font-bold text-slate-500">最近历史</h2>
            <div className="space-y-2">
              {historyTasks.slice(0, 5).map(task => (
                <div key={task.id} className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-xl text-sm">
                  <div className="flex items-center gap-3 overflow-hidden">
                    {task.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                    <span className={`truncate ${task.status === 'completed' ? 'text-slate-700' : 'text-slate-400 line-through'}`}>
                      {task.title}
                    </span>
                  </div>
                  <span className={`font-bold shrink-0 ${task.status === 'completed' ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {task.status === 'completed' ? `+${task.points}` : `-${task.penalty}`}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Add Task Modal */}
      <AnimatePresence>
        {isAddingTask && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
            >
              <form onSubmit={addTask} className="p-6 sm:p-8 space-y-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold">发布新任务</h2>
                  <button 
                    type="button"
                    onClick={() => setIsAddingTask(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <XCircle className="w-6 h-6" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">任务名称</label>
                    <input 
                      autoFocus
                      required
                      type="text" 
                      placeholder="例如：完成项目文档"
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                      value={newTask.title}
                      onChange={e => setNewTask({...newTask, title: e.target.value})}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">详细描述 (可选)</label>
                    <textarea 
                      placeholder="具体要做什么..."
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all h-24 resize-none"
                      value={newTask.description}
                      onChange={e => setNewTask({...newTask, description: e.target.value})}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">完成奖励 (积分)</label>
                      <input 
                        type="number" 
                        min="1"
                        className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        value={newTask.points}
                        onChange={e => setNewTask({...newTask, points: Number(e.target.value)})}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">失败惩罚 (积分)</label>
                      <input 
                        type="number" 
                        min="0"
                        className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        value={newTask.penalty}
                        onChange={e => setNewTask({...newTask, penalty: Number(e.target.value)})}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">截止日期 (可选)</label>
                    <input 
                      type="date" 
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                      value={newTask.dueDate}
                      onChange={e => setNewTask({...newTask, dueDate: e.target.value})}
                    />
                  </div>
                </div>

                <button 
                  type="submit"
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 rounded-2xl shadow-lg shadow-indigo-100 transition-all active:scale-[0.98]"
                >
                  确认发布
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {showRewardToast.show && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed bottom-8 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl shadow-2xl z-[100] flex items-center gap-3 font-bold text-white ${
              showRewardToast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
            }`}
          >
            {showRewardToast.type === 'success' ? <Trophy className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            {showRewardToast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <TaskQuest />
  );
}
