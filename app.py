from flask import Flask, render_template, request, jsonify, send_from_directory, session, redirect, url_for
from pymongo import MongoClient
from apscheduler.schedulers.background import BackgroundScheduler
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime, timedelta
from bson import ObjectId
import os

app = Flask(__name__)
app.secret_key = 'smartreminder_secret_2024'
app.config['UPLOAD_FOLDER'] = os.path.join('static', 'uploads')
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

client = MongoClient('mongodb://localhost:27017/')
db = client['notification_app']
reminders_col = db['reminders']
users_col     = db['users']

ALLOWED = {'jpg', 'jpeg', 'png', 'txt'}

def allowed(f): return '.' in f and f.rsplit('.',1)[1].lower() in ALLOWED
def ser(doc):
    doc['_id'] = str(doc['_id'])
    return doc
def login_required(f):
    from functools import wraps
    @wraps(f)
    def decorated(*a, **kw):
        if 'user' not in session:
            return redirect(url_for('login'))
        return f(*a, **kw)
    return decorated

# ── Auth ──────────────────────────────────────────────────────────────────────
@app.route('/')
def home():
    return render_template('index.html')

@app.route('/home')
def home_redirect():
    if 'user' in session: return redirect(url_for('dashboard'))
    return redirect(url_for('login'))

@app.route('/login', methods=['GET','POST'])
def login():
    if request.method == 'GET': return render_template('login.html')
    u = request.form.get('username','').strip()
    p = request.form.get('password','').strip()
    user = users_col.find_one({'username': u})
    if not user or not check_password_hash(user['password'], p):
        return render_template('login.html', error='Invalid username or password.')
    session['user'] = u
    return redirect(url_for('dashboard'))

@app.route('/register', methods=['GET','POST'])
def register():
    if request.method == 'GET': return render_template('register.html')
    u = request.form.get('username','').strip()
    p = request.form.get('password','').strip()
    if not u or not p:
        return render_template('register.html', error='All fields required.')
    if users_col.find_one({'username': u}):
        return render_template('register.html', error='Username already exists.')
    users_col.insert_one({'username': u, 'password': generate_password_hash(p)})
    return redirect(url_for('login'))

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))

# ── Pages ─────────────────────────────────────────────────────────────────────
@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', user=session['user'])

# ── Reminders API ─────────────────────────────────────────────────────────────
@app.route('/add', methods=['POST'])
@login_required
def add_reminder():
    try:
        title     = request.form.get('title','').strip()
        desc      = request.form.get('description','').strip()
        date_str  = request.form.get('date','').strip()
        time_str  = request.form.get('time','').strip()
        dash_type = request.form.get('dashboard_type','').strip()
        if not title or not date_str or not dash_type:
            return jsonify({'success':False,'error':'Title, date and type required.'}), 400
        if datetime.strptime(date_str,'%Y-%m-%d').date() < datetime.today().date():
            return jsonify({'success':False,'error':'Date cannot be in the past.'}), 400
        file_path = file_type = None
        if 'file' in request.files:
            f = request.files['file']
            if f and f.filename:
                if not allowed(f.filename):
                    return jsonify({'success':False,'error':'Only jpg, png, txt allowed.'}), 400
                fname = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{f.filename}"
                f.save(os.path.join(app.config['UPLOAD_FOLDER'], fname))
                file_path = fname
                file_type = fname.rsplit('.',1)[1].lower()
        doc = {'title':title,'description':desc,'date':date_str,'time':time_str,
               'dashboard_type':dash_type,'file_path':file_path,'file_type':file_type,
               'username':session['user'],'notified':False,'created_at':datetime.utcnow()}
        result = reminders_col.insert_one(doc)
        doc['_id'] = str(result.inserted_id)
        return jsonify({'success':True,'reminder':doc})
    except Exception as e:
        return jsonify({'success':False,'error':str(e)}), 500

@app.route('/get_reminders')
@login_required
def get_reminders():
    dash_type = request.args.get('type','')
    search    = request.args.get('search','').strip()
    query = {'username': session['user']}
    if dash_type: query['dashboard_type'] = dash_type
    if search:    query['title'] = {'$regex': search, '$options': 'i'}
    docs = [ser(d) for d in reminders_col.find(query).sort('date',1)]
    return jsonify({'success':True,'reminders':docs})

@app.route('/delete/<rid>', methods=['DELETE'])
@login_required
def delete_reminder(rid):
    try:
        reminders_col.delete_one({'_id':ObjectId(rid),'username':session['user']})
        return jsonify({'success':True})
    except Exception as e:
        return jsonify({'success':False,'error':str(e)}), 500

@app.route('/edit/<rid>', methods=['PUT'])
@login_required
def edit_reminder(rid):
    try:
        data = request.get_json()
        upd  = {k:data[k] for k in ['title','description','date','time'] if k in data}
        if 'date' in upd and datetime.strptime(upd['date'],'%Y-%m-%d').date() < datetime.today().date():
            return jsonify({'success':False,'error':'Date cannot be in the past.'}), 400
        reminders_col.update_one({'_id':ObjectId(rid),'username':session['user']},{'$set':upd})
        return jsonify({'success':True})
    except Exception as e:
        return jsonify({'success':False,'error':str(e)}), 500

@app.route('/due_tomorrow')
@login_required
def due_tomorrow():
    tomorrow = (datetime.today()+timedelta(days=1)).strftime('%Y-%m-%d')
    docs = [ser(d) for d in reminders_col.find({'date':tomorrow,'username':session['user']})]
    return jsonify({'success':True,'reminders':docs})

@app.route('/uploads/<filename>')
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

# ── Scheduler ─────────────────────────────────────────────────────────────────
def check_reminders():
    tomorrow = (datetime.today()+timedelta(days=1)).strftime('%Y-%m-%d')
    due = list(reminders_col.find({'date':tomorrow,'notified':False}))
    for r in due:
        print(f"[Scheduler] Due tomorrow → {r['title']} ({r['username']})")
        reminders_col.update_one({'_id':r['_id']},{'$set':{'notified':True}})

scheduler = BackgroundScheduler()
scheduler.add_job(check_reminders,'interval',minutes=1)
scheduler.start()

if __name__ == '__main__':
    app.run(debug=True, use_reloader=False)
