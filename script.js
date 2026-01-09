// --- BAĞLANTI AYARLARI ---
const SUPABASE_URL = "https://bykfumsiiwbsgnqucvnd.supabase.co";
const SUPABASE_KEY = "sb_publishable_bfspRcCpuSqyucuH1pCWXw_KtmrGmdp";
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let currentUser = null;
let currentFolder = localStorage.getItem('last_folder') || "Genel";
let currentDeleteId = null;

// --- DOM ELEMENTLERİ ---
const audioList = document.getElementById('audioList');
const noteList = document.getElementById('noteList');
const authContainer = document.getElementById('authContainer');
const appContent = document.getElementById('appContent');

// --- 1. KİMLİK DOĞRULAMA (AUTH) ---
async function handleLogin() {
    const email = document.getElementById('authEmail').value;
    const password = document.getElementById('authPassword').value;
    const { error } = await _supabase.auth.signInWithPassword({ email, password });
    if (error) alert("Giriş Hatası: " + error.message); else checkUser();
}

// --- GÜNCELLENMİŞ KAYIT OL FONKSİYONU ---
async function handleSignUp() {
    const email = document.getElementById('authEmail').value;
    const password = document.getElementById('authPassword').value;

    if (!email || !password) {
        showToast("Lütfen tüm alanları doldurun!", "error");
        return;
    }

    const { data, error } = await _supabase.auth.signUp({ email, password });

    if (error) {
        // Eğer kullanıcı zaten varsa Supabase genellikle bu hatayı döner
        if (error.message.includes("already registered") || error.status === 400) {
            showToast("Kayıtlı E-mail!", "error");
        } else {
            showToast(error.message, "error");
        }
    } else {
        // Başarı durumu
        showToast("Kayıt başarılı! Giriş yapabilirsiniz.", "success");
        document.getElementById('authEmail').value = "";
        document.getElementById('authPassword').value = "";
    }
}

async function handleLogout() {
    await _supabase.auth.signOut();
    location.reload();
}

async function checkUser() {
    const { data: { user } } = await _supabase.auth.getUser();
    if (user) {
        currentUser = user;
        authContainer.style.display = 'none';
        appContent.style.display = 'block';
        await initFolderSystem(); // <--- Buraya 'await' ekledik
        loadDataFromSupabase();
    }
}

// --- 2. DOSYA YÜKLEME (STORAGE + DB) ---
async function handleUpload(e, type) {
    const file = e.target.files[0];
    if (!file) return;

    // Dosya yolu: kullanıcı_id/zaman_dosyaadı
    const filePath = `${currentUser.id}/${Date.now()}_${file.name}`;
    
    // Storage'a yükle
    const { error: upError } = await _supabase.storage
        .from('medya')
        .upload(filePath, file);

    if (upError) return alert("Yükleme başarısız: " + upError.message);

    // URL al
    const { data: urlData } = _supabase.storage.from('medya').getPublicUrl(filePath);

    // Database'e kaydet
    const { error: dbError } = await _supabase.from('dosyalar').insert([{
        name: type === 'note' ? "Yeni Not" : file.name,
        data: urlData.publicUrl,
        type: type,
        folder: currentFolder,
        user_id: currentUser.id
    }]);

    if (!dbError) loadDataFromSupabase(); else alert("Veritabanı hatası: " + dbError.message);
    e.target.value = "";
}

document.getElementById('audioInput').addEventListener('change', (e) => handleUpload(e, 'audio'));
document.getElementById('noteInput').addEventListener('change', (e) => handleUpload(e, 'note'));

// --- 3. VERİ YÖNETİMİ ---
async function loadDataFromSupabase() {
    const { data, error } = await _supabase
        .from('dosyalar')
        .select('*')
        .eq('user_id', currentUser.id)
        .eq('folder', currentFolder);

    if (error) return console.error("Veri çekme hatası:", error.message);

    audioList.innerHTML = "";
    noteList.innerHTML = "";
    data.forEach(item => item.type === 'audio' ? renderAudio(item) : renderNote(item));
}

async function deleteFromDB() {
    if (!currentDeleteId) return;

    // Önce dosya URL'sini al (Storage'dan silmek için)
    const { data: item } = await _supabase
        .from('dosyalar')
        .select('data')
        .eq('id', currentDeleteId)
        .single();

    if (item) {
        // URL'den dosya yolunu ayıkla
        const filePath = item.data.split('/storage/v1/object/public/medya/')[1];
        
        // 1. Storage'dan sil
        await _supabase.storage.from('medya').remove([filePath]);

        // 2. Database'den sil
        const { error } = await _supabase.from('dosyalar').delete().eq('id', currentDeleteId);

        if (!error) {
            document.getElementById(`item-${currentDeleteId}`)?.remove();
            closeDeleteModal();
        }
    }
}

// --- 4. RENDER FONKSİYONLARI ---
function renderAudio(obj) {
    const div = document.createElement('div');
    div.className = 'audio-item';
    div.id = `item-${obj.id}`;
    div.innerHTML = `
        <div class="item-actions">
            <button class="action-btn" onclick="openEditModal(${obj.id})">✏️</button>
            <button class="action-btn" onclick="deleteItem(${obj.id})">🗑️</button>
        </div>
        <p id="title-${obj.id}" style="font-weight:bold; margin-bottom:5px;">${obj.name}</p>
        <audio controls src="${obj.data}"></audio>
        <div class="time-jump-container" style="display:flex; align-items:center; justify-content:center; gap:8px; margin:10px 0;">
            <input type="number" placeholder="DK" class="jump-input dk" min="0" style="width:50px; padding:5px; border-radius:5px; border:none; background:rgba(0,0,0,0.3); color:white;">
            <span>:</span>
            <input type="number" placeholder="SN" class="jump-input sn" min="0" max="59" style="width:50px; padding:5px; border-radius:5px; border:none; background:rgba(0,0,0,0.3); color:white;">
            <button onclick="jumpToTime(this)" class="speed-btn" style="background:var(--primary); padding:5px 10px;">GİT</button>
        </div>
        <div class="speed-controls">
            <button class="speed-btn active" onclick="setSpeed(this, 1)">1x</button>
            <button class="speed-btn" onclick="setSpeed(this, 1.5)">1.5x</button>
            <button class="speed-btn" onclick="setSpeed(this, 2)">2x</button>
            <button class="speed-btn" onclick="setSpeed(this, 3)">3x</button>
        </div>
    `;
    audioList.prepend(div);
}

function renderNote(obj) {
    const div = document.createElement('div');
    div.className = 'note-item';
    div.id = `item-${obj.id}`;
    div.innerHTML = `
        <div class="item-actions">
            <button class="action-btn" onclick="openEditModal(${obj.id})">✏️</button>
            <button class="action-btn" onclick="deleteItem(${obj.id})">🗑️</button>
        </div>
        <img src="${obj.data}" class="note-img" onclick="openImageModal('${obj.data}')" style="cursor:zoom-in">
        <p id="title-${obj.id}" style="font-size:0.8rem; margin-top:5px; text-align:center">${obj.name}</p>
    `;
    noteList.prepend(div);
}

// --- 5. KLASÖR SİSTEMİ (SUPABASE ENTEGRELİ) ---
async function initFolderSystem() {
    const select = document.getElementById('folderSelect');
    
    // Supabase'den klasörleri çek
    let { data: folders, error } = await _supabase
        .from('klasorler')
        .select('name')
        .eq('user_id', currentUser.id);

    // Eğer tablo boşsa varsayılan "Genel" klasörünü oluştur
    if (folders && folders.length === 0) {
        await _supabase.from('klasorler').insert([{ name: "Genel", user_id: currentUser.id }]);
        return initFolderSystem();
    }

    select.innerHTML = folders.map(f => `<option value="${f.name}" ${f.name === currentFolder ? 'selected' : ''}>${f.name}</option>`).join('');
    
    select.onchange = (e) => {
        currentFolder = e.target.value;
        localStorage.setItem('last_folder', currentFolder);
        loadDataFromSupabase();
    };
}

async function addNewFolder() {
    openInputModal("Yeni Klasör Adı", "", async (name) => {
        if (!name) return;
        
        // Supabase'e ekle
        const { error } = await _supabase
            .from('klasorler')
            .insert([{ name: name, user_id: currentUser.id }]);

        if (error) {
            alert("Klasör eklenemedi (Zaten mevcut olabilir)");
        } else {
            initFolderSystem();
        }
    });
}

// --- 6. YARDIMCI KONTROLLER ---
function jumpToTime(btn) {
    const container = btn.parentElement;
    const dk = parseInt(container.querySelector('.dk').value) || 0;
    const sn = parseInt(container.querySelector('.sn').value) || 0;
    const audio = container.closest('.audio-item').querySelector('audio');
    audio.currentTime = (dk * 60) + sn;
}

function setSpeed(btn, s) {
    const audio = btn.closest('.audio-item').querySelector('audio');
    audio.playbackRate = s;
    btn.parentElement.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}

async function openEditModal(id) {
    const { data } = await _supabase.from('dosyalar').select('name').eq('id', id).single();
    openInputModal("İsmi Düzenle", data.name, async (newName) => {
        const { error } = await _supabase.from('dosyalar').update({ name: newName }).eq('id', id);
        if (!error) document.getElementById(`title-${id}`).innerText = newName;
    });
}

// --- 7. MODALLAR VE ZOOM ---
function deleteItem(id) { currentDeleteId = id; document.getElementById('deleteModal').style.display = 'flex'; }
function closeDeleteModal() { document.getElementById('deleteModal').style.display = 'none'; }
document.getElementById('confirmDeleteBtn')?.addEventListener('click', deleteFromDB);

const imageModal = document.getElementById('imageModal');
const fullImage = document.getElementById('fullImage');
function openImageModal(src) { fullImage.src = src; imageModal.style.display = 'flex'; }
function closeImageModal() { imageModal.style.display = 'none'; }

// Input Modal Mantığı
const inputModal = document.getElementById('inputModal');
const inputModalField = document.getElementById('inputModalField');
let inputModalAction = null;

function openInputModal(title, val, action) {
    document.getElementById('inputModalTitle').innerText = title;
    inputModalField.value = val;
    inputModalAction = action;
    inputModal.style.display = 'flex';
}
function closeInputModal() { inputModal.style.display = 'none'; }
document.getElementById('inputModalSaveBtn')?.addEventListener('click', () => {
    if (inputModalField.value.trim() && inputModalAction) {
        inputModalAction(inputModalField.value.trim());
        closeInputModal();
    }
});

// Oturum Kontrolü
document.addEventListener('DOMContentLoaded', checkUser);

// --- GELİŞMİŞ BİLDİRİM FONKSİYONU ---
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    // Tipine göre (success veya error) sınıf ekliyoruz
    toast.className = `toast ${type}`;
    
    // İkonu tipine göre seçiyoruz
    const icon = type === 'success' ? '✅' : '❌';
    toast.innerHTML = `<span>${icon}</span> ${message}`;
    
    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}