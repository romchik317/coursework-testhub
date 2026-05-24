const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const bcrypt = require('bcrypt'); 
const session = require('express-session'); 

const fs = require('fs');
if (!fs.existsSync('./public/uploads')) {
    fs.mkdirSync('./public/uploads', { recursive: true });
}

const storage = multer.diskStorage({
    destination: './public/uploads/',
    filename: (req, file, cb) => {
        cb(null, 'bug-' + Date.now() + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });
const app = express();
const port = 3000;

// Налаштування сесій
app.use(session({
    secret: 'testhub-super-secret-key-2026', 
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: false, 
        maxAge: 1000 * 60 * 60 * 24 
    }
}));


app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));
app.use(cors());
app.use(express.json());


const db = new sqlite3.Database('./database.sqlite');

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS test_cases (
        id INTEGER PRIMARY KEY, 
        title TEXT, 
        priority TEXT, 
        status TEXT,
        description TEXT,
        steps TEXT,
        expected_result TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    db.serialize(() => {
db.run(`ALTER TABLE issues ADD COLUMN attachment TEXT`, (err) => {
});
    db.run(`CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`INSERT OR IGNORE INTO projects (id, name) VALUES (1, 'Default Project')`);

    db.run(`ALTER TABLE test_cases ADD COLUMN project_id INTEGER DEFAULT 1`, (err) => {});
    db.run(`ALTER TABLE issues ADD COLUMN project_id INTEGER DEFAULT 1`, (err) => {});
});
    db.run(`CREATE TABLE IF NOT EXISTS issues (
        id INTEGER PRIMARY KEY, 
        title TEXT, 
        status TEXT,
        priority TEXT,
        project TEXT,
        description TEXT,
        steps TEXT,
        expected_result TEXT,
        actual_result TEXT,
        environment TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT DEFAULT 'Viewer',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    db.get("SELECT COUNT(*) as count FROM issues", (err, row) => {
        if (row.count === 0) {
            db.run("INSERT INTO issues (title, status, priority, project) VALUES ('Помилка авторизації', 'Open', 'Critical', 'Lacima Analytics')");
        }
    });
});
function requireAuth(req, res, next) {
    if (req.session && req.session.user) {
        return next(); 
    }
    return res.status(401).json({ error: "Не авторизовано. Будь ласка, увійдіть в систему." });
}

function requireWriteAccess(req, res, next) {
    if (req.session && req.session.user && (req.session.user.role === 'Admin' || req.session.user.role === 'Tester')) {
        return next();
    }
    return res.status(403).json({ error: "У вас немає прав для виконання цієї дії. Тільки перегляд." });
}
app.post('/api/register', async (req, res) => {
    const { fullName, email, password, role } = req.body;

    if (!fullName || !email || !password) {
        return res.status(400).json({ error: "Будь ласка, заповніть всі обов'язкові поля" });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        const query = `INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)`;
        db.run(query, [fullName, email, hashedPassword, role || 'Viewer'], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE')) {
                    return res.status(400).json({ error: "Користувач з таким email вже існує" });
                }
                return res.status(500).json({ error: "Помилка бази даних" });
            }
            res.json({ message: "Реєстрація успішна!", id: this.lastID });
        });
    } catch (error) {
        res.status(500).json({ error: "Помилка сервера при шифруванні пароля" });
    }
});

app.post('/api/login', (req, res) => {
    const { email, password } = req.body;

    db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
        if (err) return res.status(500).json({ error: "Помилка бази даних" });
        if (!user) return res.status(400).json({ error: "Користувача з таким email не знайдено" });

        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return res.status(400).json({ error: "Неправильний пароль" });
        }

        req.session.user = {
            id: user.id,
            fullName: user.full_name,
            email: user.email,
            role: user.role
        };

        res.json({ message: "Успішний вхід!", user: req.session.user });
    });
});

app.post('/api/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) return res.status(500).json({ error: "Помилка при виході" });
        res.clearCookie('connect.sid'); 
        res.json({ message: "Ви успішно вийшли" });
    });
});

app.get('/api/me', (req, res) => {
    if (req.session && req.session.user) {
        res.json(req.session.user);
    } else {
        res.status(401).json({ error: "Не авторизовано" });
    }
});
app.get('/api/stats', (req, res) => {
    db.get("SELECT COUNT(*) as total FROM test_cases", (err, t) => {
        db.get("SELECT COUNT(*) as open FROM issues WHERE status != 'Resolved' AND status != 'Canceled'", (err, o) => {
            db.get("SELECT COUNT(*) as fixed FROM issues WHERE status = 'Resolved'", (err, f) => {
                res.json({ totalTests: t?.total || 0, openIssues: o?.open || 0, fixedIssues: f?.fixed || 0 });
            });
        });
    });
});

app.get('/api/issues', (req, res) => {
    db.all("SELECT * FROM issues ORDER BY id DESC", [], (err, rows) => {
        res.json(rows);
    });
});

app.post('/api/issues', requireWriteAccess, upload.single('attachment'), (req, res) => {
    const { 
        title, description, steps, expected_result, 
        actual_result, environment, priority, status, projectId 
    } = req.body;

    const attachment = req.file ? req.file.filename : null;

    const query = `INSERT INTO issues (
        title, description, steps, expected_result, 
        actual_result, environment, priority, status, project_id, attachment
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
        title, 
        description, 
        steps, 
        expected_result, 
        actual_result, 
        environment, 
        priority || 'Medium', 
        status || 'Open', 
        projectId || 1,
        attachment 
    ];

    db.run(query, params, function(err) {
        if (err) {
            console.error(err);
            return res.status(500).json({ error: "Помилка бази даних" });
        }
        res.json({ id: this.lastID, message: "Баг успішно створено зі вкладенням!" });
    });
});

app.get('/api/issues/:id', (req, res) => {
    const query = `SELECT * FROM issues WHERE id = ?`;
    db.get(query, [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: "Помилка бази" });
        if (!row) return res.status(404).json({ error: "Баг не знайдено" });
        res.json(row);
    });
});

app.put('/api/issues/:id', requireWriteAccess, upload.single('attachment'), (req, res) => {

    const { 
        title, description, steps, expected_result, 
        actual_result, environment, priority, status, projectId 
    } = req.body;
    
    const bugId = req.params.id;

    if (req.file) {
        const attachment = req.file.filename;
        const query = `UPDATE issues SET title=?, description=?, steps=?, expected_result=?, actual_result=?, environment=?, priority=?, status=?, project_id=?, attachment=? WHERE id=?`;
        
        db.run(query, [title, description, steps, expected_result, actual_result, environment, priority || 'Medium', status || 'Open', projectId || 1, attachment, bugId], function(err) {
            if (err) return res.status(500).json({ error: "Помилка бази даних" });
            res.json({ message: "Баг та файл успішно оновлено!" });
        });
    } else {
        const query = `UPDATE issues SET title=?, description=?, steps=?, expected_result=?, actual_result=?, environment=?, priority=?, status=?, project_id=? WHERE id=?`;
        
        db.run(query, [title, description, steps, expected_result, actual_result, environment, priority || 'Medium', status || 'Open', projectId || 1, bugId], function(err) {
            if (err) return res.status(500).json({ error: "Помилка бази даних" });
            res.json({ message: "Баг успішно оновлено!" });
        });
    }
});
app.delete('/api/issues/:id', (req, res) => {
    db.run("DELETE FROM issues WHERE id = ?", [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Баг успішно видалено!" });
    });
});

app.get('/api/test-cases', (req, res) => {
    db.all("SELECT * FROM test_cases ORDER BY id DESC", [], (err, rows) => res.json(rows || []));
});

app.get('/api/test-cases/:id', (req, res) => {
    db.get("SELECT * FROM test_cases WHERE id = ?", [req.params.id], (err, row) => res.json(row || {}));
});

app.post('/api/test-cases', requireWriteAccess, (req, res) => {
    const { title, description, steps, expectedResult, priority, projectId } = req.body;

    const query = `INSERT INTO test_cases (title, description, steps, expected_result, priority, status, project_id) 
                   VALUES (?, ?, ?, ?, ?, 'Untested', ?)`;
    
    db.run(query, [title, description, steps, expectedResult, priority, projectId || 1], function(err) {
        if (err) return res.status(500).json({ error: "Помилка бази даних" });
        res.json({ id: this.lastID, message: "Тест-кейс успішно створено!" });
    });
});

app.put('/api/test-cases/:id', (req, res) => {
    const { title, priority, status, description, steps, expected_result } = req.body;
    db.run(
        `UPDATE test_cases SET title=?, priority=?, status=?, description=?, steps=?, expected_result=? WHERE id=?`,
        [title, priority, status, description, steps, expected_result, req.params.id],
        () => res.json({ message: "Оновлено" })
    );
});

app.delete('/api/test-cases/:id', (req, res) => {
    db.run("DELETE FROM test_cases WHERE id = ?", [req.params.id], () => res.json({ message: "Видалено" }));
});

app.post('/api/execute-test', (req, res) => {
    const { test_case_id, status } = req.body;
    if (status === 'failed') {
        const title = `Провалено тест #${test_case_id}`;
        db.run("INSERT INTO issues (title, status, priority, project) VALUES (?, 'Open', 'High', 'Не вказано')", [title], function(err) {
            res.json({ message: "Баг створено!" });
        });
    } else {
        res.json({ message: "Успіх!" });
    }
});
app.post('/api/projects', requireWriteAccess, (req, res) => {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: "Назва проєкту обов'язкова" });

    db.run(`INSERT INTO projects (name) VALUES (?)`, [name], function(err) {
        if (err) return res.status(500).json({ error: "Помилка бази даних" });
        res.json({ id: this.lastID, name });
    });
});
app.delete('/api/projects/:id', (req, res) => {
    const projectId = req.params.id;

    db.run('DELETE FROM issues WHERE project_id = ?', [projectId], (err) => {
        if (err) console.error("Помилка видалення багів:", err);

        db.run('DELETE FROM test_cases WHERE project_id = ?', [projectId], (err) => {
            if (err) console.error("Помилка видалення тестів:", err);
            
            db.run('DELETE FROM projects WHERE id = ?', [projectId], function(err) {
                if (err) {
                    console.error("Помилка при видаленні проєкту:", err);
                    return res.status(500).json({ error: "Помилка бази даних" });
                }
                
                res.json({ message: "Проєкт та всі його дані успішно видалено" });
            });
        });
    });
});
app.get('/api/projects', (req, res) => {
 
    const query = `
        SELECT 
            p.id, 
            p.name,
            (SELECT COUNT(*) FROM test_cases tc WHERE tc.project_id = p.id) as test_count,
            (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id AND i.status != 'Resolved') as open_bug_count
        FROM projects p
        ORDER BY p.id DESC
    `;

    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: "Помилка при отриманні проєктів" });
        res.json(rows);
    });
});

app.listen(port, () => console.log(`🚀 Сервер: http://localhost:${port}`));