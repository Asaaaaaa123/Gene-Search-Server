# Gene Search Server

## 快速启动

### 1. 启动后端服务器

**方法一：使用启动脚本（推荐）**
```bash
# 在项目根目录运行
python start_backend.py
```

**方法二：直接启动**
```bash
cd backend
python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
```

**方法三：使用 server.py**
```bash
cd backend
python server.py
```

### 2. 启动前端

**安装依赖（首次或拉取后需要）：**
```bash
cd genegen
npm install
```

**启动开发服务器并打开页面：**
```bash
npm run dev
```
然后在浏览器中打开 **http://localhost:3000**。终端显示 `Ready` 或 `Local: http://localhost:3000` 即表示前端已启动；仅运行 `npm install` 不会启动服务器，必须再运行 `npm run dev`。

### 3. Popcorn Genetic（Bone Spatial Studio，Visium HD 骨病灶分析）

`popcorn/` 是 Popcorn Genetic 项目本身；后端在 `/popcorn` 挂载它（`backend/popcorn_mount.py`，环境变量见文件开头），
前端把 `/popcorn` 转发到后端，主页 IVCCA 旁的 **Popcorn Genetic** 按钮即打开它。本地运行时，后端的 Python 环境还需要安装
Popcorn Genetic 的依赖：

```bash
pip install -r backend/requirements.txt -r popcorn/requirements.txt
```

后端必须以单进程运行（`WORKERS=1`）。在线版本只读取服务器数据目录和合成演示数据，详见 `popcorn/README.md` 的 “Online” 一节。

### 4. ChemoTox Explore 的每只小鼠表达量（Count per mouse）

每个器官的工作簿有两个表：GSA 表（即 `backend/data/<Organ>.xlsx` 中的统计结果）和 “Count per mouse” 表，每只小鼠一列，
如 `kidney_control_m3`：control 为未处理，10mg 为奥沙利铂 10 mg/kg 处理，m1、m2… 为小鼠编号；缺少的小鼠表示其 RNA 已降解、没有数据。
用下面的脚本把 count 表导入为 `backend/data/count_per_mouse/<Organ>.csv`（器官名按文件名匹配，也可用 `--organ` 指定），
重启后端后，ChemoTox Explore 的搜索结果下方会出现 “Count per Mouse” 点图（选择一个器官，对照组和 10 mg/kg 组左右对比）：

```bash
python backend/scripts/import_count_per_mouse.py "Heart.xlsx" "Kidney.xlsx"
```

## 故障排除

### API 连接问题

如果遇到 "Failed to fetch" 错误：

1. **检查后端是否运行**
   - 确保后端服务器在端口 8000 上运行
   - 访问 http://localhost:8000/docs 验证

2. **检查端口占用**
   ```bash
   # Windows
   netstat -ano | findstr :8000
   
   # Linux/Mac
   lsof -i :8000
   ```

3. **停止占用端口的服务**
   ```bash
   # Windows (替换 PID 为实际进程ID)
   taskkill /PID <PID> /F
   
   # Linux/Mac
   kill -9 <PID>
   ```

### MongoDB 连接问题

后端服务器现在可以启动，即使没有 MongoDB 连接：
- 如果 MongoDB 可用，将使用数据库功能
- 如果 MongoDB 不可用，服务器仍会启动，但某些功能可能受限

### 环境变量配置

创建 `.env.local` 文件（前端）：
```bash
NEXT_PUBLIC_API_URL=http://localhost:8000
```

## 服务器状态

- 🟢 **绿色**：API 已连接
- 🔴 **红色**：API 连接断开
- 🟡 **黄色**：正在检查连接

## 测试连接

1. 使用页面上的 "Test Connection" 按钮
2. 检查 API 状态指示器
3. 访问 http://localhost:8000/docs 查看 API 文档

## 常见问题

**Q: 端口 8000 被占用怎么办？**
A: 停止占用端口的服务，或修改前端配置使用其他端口

**Q: MongoDB 连接失败怎么办？**
A: 服务器仍会启动，但某些功能可能受限

**Q: 前端显示 "Failed to fetch" 怎么办？**
A: 检查后端服务器是否在运行，端口是否正确

## License

©2025 Washington University. This software (including ThematicGO) is provided under a non-commercial, non-clinical research license; see [LICENSE](LICENSE) for the full terms.
