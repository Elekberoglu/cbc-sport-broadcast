/* CBC Sport Broadcast — əsas tətbiq məntiqi */
(function (g) {
    'use strict';
    const C = g.CBC;
    const $ = id => document.getElementById(id);
    const STORE = 'cbc_sport_broadcast_v1';
    const HISTORY_MAX = 20;       // saxlanılan qrafik versiyalarının sayı

    // ---------- Vəziyyət ----------
    let state = load();
    let currentTab = 'my';
    let pendingFile = null;       // təsdiq gözləyən fayl
    const weatherCache = {};

    function defaultState() {
        return {
            profile: { name: '', role: '', avatar: null, team: '' },
            shoots: [],
            people: {},
            archive: [],
            history: [],
            meta: { version: 0, uploadedAt: null, fileName: null, image: null },
            notify: { enabled: false, off: false }, // off: istifadəçi əllə söndürüb
            theme: 'system'
        };
    }
    function load() {
        let s = null;
        try {
            const raw = localStorage.getItem(STORE);
            if (raw) s = Object.assign(defaultState(), JSON.parse(raw));
        } catch (e) { /* */ }
        s = s || defaultState();
        // Köhnə versiyadan qalan nümunə (saxta) məlumatı təmizlə
        if (s.meta && s.meta.sample) {
            s.shoots = []; s.people = {}; s.meta = defaultState().meta;
        }
        s.history = s.history || [];
        if (s.profile && s.profile.name && !s.profile.team) s.profile.team = 'sts'; // köhnə istifadəçilər
        delete s.work;
        return s;
    }
    function save() {
        try { localStorage.setItem(STORE, JSON.stringify(state)); }
        catch (e) {
            // Yer çatmırsa, ən köhnə tarixçəni sil və yenidən cəhd et
            if (state.history.length > 3) { state.history = state.history.slice(-3); try { localStorage.setItem(STORE, JSON.stringify(state)); return; } catch (e2) { /* */ } }
            toast('Yaddaş doludur — şəkil ölçüsünü kiçildin');
        }
    }

    // ---------- Köhnə köməkçilər ----------
    function toast(msg, ms) {
        const t = $('toast');
        t.textContent = msg;
        t.style.opacity = '1';
        clearTimeout(toast._t);
        toast._t = setTimeout(() => { t.style.opacity = '0'; }, ms || 2600);
    }
    function openModal(id) { const m = $(id); m.classList.remove('hidden'); m.classList.add('flex'); }
    function closeModal(id) { const m = $(id); m.classList.add('hidden'); m.classList.remove('flex'); }
    function confirmBox(text, o) {
        o = o || {};
        return new Promise(res => {
            $('confirm-text').textContent = text;
            $('confirm-title').textContent = o.title || '';
            $('confirm-title').classList.toggle('hidden', !o.title);
            $('confirm-icon').className = 'fa-solid ' + (o.icon || 'fa-trash-can');
            $('confirm-yes').textContent = o.yes || 'Sil';
            $('confirm-no').textContent = o.no || 'Ləğv et';
            openModal('confirm-modal');
            const done = v => { closeModal('confirm-modal'); $('confirm-yes').onclick = $('confirm-no').onclick = null; res(v); };
            $('confirm-yes').onclick = () => done(true);
            $('confirm-no').onclick = () => done(false);
        });
    }
    function fileSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
    function isImageFile(f) { return /^image\//.test(f.type) || /\.(png|jpe?g|heic|webp)$/i.test(f.name || ''); }

    function team() { return state.profile.team === 'operator' ? 'operator' : 'sts'; }
    function opName() { return state.profile.opAlias || (team() === 'operator' ? state.profile.name : ''); }
    function isMine(s) {
        if (s.manual) return true;
        const isOp = s.source === 'operator';
        if (team() === 'operator' ? !isOp : isOp) return false; // hər komanda yalnız öz cədvəl növünü görür
        if (s.mine) return true;
        if (s.source === 'operator') return !!opName() && (s.crew || []).some(n => C.opSameName(n, opName()));
        return (s.crew || []).some(n => C.nameMatch(n, state.profile.name));
    }
    const OP_ICON = { studio: 'fa-building', outside: 'fa-van-shuttle', sts: 'fa-satellite-dish', duty: 'fa-user-shield' };
    function myShoots() { return state.shoots.filter(isMine); }

    function status(s) {
        // Başlama vaxtı çatan kimi "Tamamlandı": başlama saatı → yoxdursa yığışma/növbə saatı → yoxdursa günün sonu
        const t = C.dateTime(s.date, s.start || s.gather || '23:59');
        if (!t) return 'active';
        return Date.now() >= t.getTime() ? 'completed' : 'active';
    }
    function sortKey(s) { const d = C.dateTime(s.date, s.start || s.gather || '23:59'); return d ? d.getTime() : 0; }

    // ---------- Profil ----------
    function applyTeamUI() {
        const op = team() === 'operator';
        $('list-title').textContent = op ? 'Həftəlik Növbə Cədvəli' : 'Həftəlik Çəkiliş Cədvəli';
        $('pf-name-label').textContent = op ? 'Ad (operator cədvəlindəki kimi)' : 'Soyad Ad';
        setTeamButtons('#pf-team', team());
    }
    function renderProfile() {
        applyTeamUI();
        $('profile-name').textContent = state.profile.name || 'Adınızı daxil edin';
        $('clear-all').classList.toggle('hidden', !state.shoots.length);
        fitName();
        $('profile-role').textContent = state.profile.role || 'Vəzifəni daxil et';
        const av = $('avatar-container');
        if (state.profile.avatar) av.innerHTML = '<img src="' + state.profile.avatar + '" alt="" class="w-full h-full object-cover">';
        else av.textContent = state.profile.name ? C.initials(state.profile.name) : '?';
        const vl = $('version-label');
        vl.classList.toggle('hidden', !state.meta.version);
        vl.innerHTML = state.meta.version ? '<i class="fa-solid fa-code-branch mr-1"></i>Qrafik v' + state.meta.version + ' · tarixçə' : '';
    }

    /** Ad və soyad bir sətirdə qalsın: yer çatmırsa şrift kiçilir (kəsilmir) */
    function fitName() {
        const el = $('profile-name');
        let size = 17;
        el.style.fontSize = size + 'px';
        while (el.scrollWidth > el.clientWidth + 0.5 && size > 11) { size -= 0.5; el.style.fontSize = size + 'px'; }
    }

    function resizeImage(file, max, quality) {
        return new Promise((res, rej) => {
            const r = new FileReader();
            r.onerror = rej;
            r.onload = () => {
                const img = new Image();
                img.onerror = rej;
                img.onload = () => {
                    const k = Math.min(1, max / Math.max(img.width, img.height));
                    const cv = document.createElement('canvas');
                    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
                    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                    res(cv.toDataURL('image/jpeg', quality || 0.85));
                };
                img.src = r.result;
            };
            r.readAsDataURL(file);
        });
    }

    // ---------- Cədvəlim ----------
    const CANCEL_BADGE = '<span class="cancel-badge"><i class="fa-solid fa-ban mr-1"></i>LƏĞV EDİLDİ</span>';
    function cardHTML(item, opts) {
        const op = item.source === 'operator';
        if (op && !item.detailed) return opCardHTML(item, opts);
        const trip = C.isTrip(item.venue);
        const opBadge = op ? '<span class="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid ' + (OP_ICON[item.kind] || 'fa-video') + ' mr-1"></i>' + C.esc(item.opLabel || 'Operator') + '</span>' : '';
        const opTeam = op ? (item.crew || []).filter(n => !C.opSameName(n, opName())) : [];
        const city = C.detectCity(item.venue).name;
        const done = status(item) === 'completed';
        const today = item.date === C.todayISO();
        const locationBadge = trip
            ? '<span class="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid fa-bus mr-1"></i>Ezamiyyət: ' + C.esc(city) + '</span>'
            : '<span class="bg-gray-100 text-gray-700 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid fa-building mr-1"></i>Bakı</span>';
        const broadcastBadge = item.type === 'yazı'
            ? '<span class="bg-gray-500 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded shadow-sm shrink-0">YAZI</span>'
            : '<span class="bg-red-500 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded shadow-sm shrink-0">CANLI</span>';
        const stateBadge = item.cancelled ? CANCEL_BADGE : (done
            ? '<span class="text-[10px] font-bold text-gray-500 bg-gray-200 px-2 py-0.5 rounded-full"><i class="fa-solid fa-check mr-1"></i>Tamamlandı</span>'
            : '');

        return '' +
        '<div' + (op ? ' data-card="' + item.id + '"' : '') + ' class="' + (op ? 'card-tap cursor-pointer ' : '') + 'bg-white rounded-2xl p-4 border transition relative ' + (item.cancelled ? 'is-cancelled' : done ? 'opacity-60 bg-gray-50 border-gray-200' : (today ? 'card-today' : (opts.next ? 'border-blue-200 shadow-md ring-1 ring-blue-100' : 'border-gray-100 shadow-sm'))) + '">' +
            '<div class="flex justify-between items-start mb-2 gap-2">' +
                '<div class="flex items-center flex-wrap gap-1.5 min-w-0">' +
                    '<span class="text-xs font-bold text-gray-500 whitespace-nowrap"><i class="fa-regular fa-calendar mr-1"></i>' + C.esc(C.fmtDate(item.date)) + ', ' + C.esc(C.weekday(item.date)) + '</span>' +
                    opBadge + locationBadge + stateBadge +
                '</div>' +
                '<div class="relative shrink-0">' +
                    '<button data-menu="' + item.id + '" class="text-gray-400 w-8 h-8 -mr-2 -mt-1 flex items-center justify-center" aria-label="Menyu"><i class="fa-solid fa-ellipsis-vertical"></i></button>' +
                    '<div id="menu-' + item.id + '" class="menu hidden absolute right-0 top-7 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-32 text-xs">' +
                        '<button data-edit="' + item.id + '" class="w-full text-left px-3 py-2 text-gray-700 flex items-center"><i class="fa-solid fa-pen-to-square mr-2 text-blue-500"></i> Redaktə et</button>' +
                        '<button data-del="' + item.id + '" class="w-full text-left px-3 py-2 text-red-600 flex items-center"><i class="fa-solid fa-trash-can mr-2"></i> Sil</button>' +
                    '</div>' +
                '</div>' +
            '</div>' +
            '<div class="flex items-center justify-between my-2 gap-2">' +
                '<div class="flex items-center gap-2 min-w-0">' +
                    '<i class="fa-solid ' + C.sportIcon(item.sport) + ' text-base"></i>' +
                    '<h3 class="font-bold text-sm text-gray-900 leading-snug">' + C.esc(item.match) + '</h3>' +
                '</div>' +
                broadcastBadge +
            '</div>' +
            (item.venue ? '<p class="text-[11px] text-gray-500 -mt-1 mb-1"><i class="fa-solid fa-location-dot mr-1 text-gray-400"></i>' + C.esc(item.venue) + '</p>' : '') +
            (item.sts && !op ? '<p class="text-[11px] text-gray-500 mb-1"><i class="fa-solid fa-truck mr-1 text-gray-400"></i>STS: <span class="font-semibold text-gray-700">' + C.esc(item.sts) + '</span></p>' : '') +
            (opTeam.length || (op && item.extra) ? '<p class="text-[11px] text-gray-500 mb-1"><i class="fa-solid fa-users mr-1 text-gray-400"></i>Komanda: <span class="text-gray-700">' + C.esc(opTeam.join(', ')) + (item.extra ? ' +' + item.extra : '') + '</span></p>' : '') +
            '<p class="text-[11px] text-gray-500 mb-1"><i class="fa-solid fa-bolt mr-1 ' + (item.flash ? 'text-amber-500' : 'text-gray-300') + '"></i>Matç öncəsi/sonrası: ' +
                (item.flash ? '<span class="font-semibold text-gray-700">' + C.esc(item.flash) + '</span>' : '<span class="text-gray-400">yoxdur</span>') + '</p>' +
            '<div class="weather text-xs text-sky-700 bg-sky-50 px-2.5 py-2 rounded-xl my-2 border border-sky-100 font-medium" data-wx="' + item.id + '">' + weatherHTML(item) + '</div>' +
            '<div class="grid grid-cols-2 gap-3 mt-3 pt-2 border-t border-gray-100">' +
                '<div class="bg-blue-50/70 border border-blue-100 rounded-xl p-2.5 text-center">' +
                    '<span class="text-[10px] text-blue-600 uppercase font-bold tracking-wide block mb-0.5">Yığışma Saatı</span>' +
                    '<span class="text-base font-black text-blue-900">' + C.esc(item.gather || '—') + '</span>' +
                    (item.gatherNote ? ' <span class="text-[10px] font-black text-blue-700 bg-blue-100 rounded px-1 align-middle">' + C.esc(item.gatherNote) + '</span>' : '') +
                '</div>' +
                '<div class="bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-center">' +
                    '<span class="text-[10px] text-gray-500 uppercase font-bold tracking-wide block mb-0.5">Başlama Saatı</span>' +
                    '<span class="text-base font-black text-gray-900">' + C.esc(item.start || '—') + '</span>' +
                '</div>' +
            '</div>' +
            (done || item.cancelled ? '' : dayBannerHTML(item)) +
        '</div>';
    }

    function menuHTML(item) {
        return '<div class="relative shrink-0">' +
            '<button data-menu="' + item.id + '" class="text-gray-400 w-8 h-8 -mr-2 -mt-1 flex items-center justify-center" aria-label="Menyu"><i class="fa-solid fa-ellipsis-vertical"></i></button>' +
            '<div id="menu-' + item.id + '" class="menu hidden absolute right-0 top-7 bg-white border border-gray-100 rounded-xl shadow-lg z-20 py-1 w-32 text-xs">' +
                '<button data-edit="' + item.id + '" class="w-full text-left px-3 py-2 text-gray-700 flex items-center"><i class="fa-solid fa-pen-to-square mr-2 text-blue-500"></i> Redaktə et</button>' +
                '<button data-del="' + item.id + '" class="w-full text-left px-3 py-2 text-red-600 flex items-center"><i class="fa-solid fa-trash-can mr-2"></i> Sil</button>' +
            '</div></div>';
    }
    /** Operator növbəsi kartı: Studiya / Şirkətdən kənar / STS-N / Növbətçi (+ istifadəçinin əlavə etdiyi məlumatlar) */
    function opCardHTML(item, opts) {
        const done = status(item) === 'completed';
        const today = item.date === C.todayISO();
        const kindBadge = '<span class="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid ' + (OP_ICON[item.kind] || 'fa-video') + ' mr-1"></i>' + C.esc(item.opLabel || 'Operator') + '</span>';
        const trip = item.venue && C.isTrip(item.venue);
        const locBadge = !item.venue ? '' : (trip
            ? '<span class="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid fa-bus mr-1"></i>Ezamiyyət: ' + C.esc(C.detectCity(item.venue).name) + '</span>'
            : '<span class="bg-gray-100 text-gray-700 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"><i class="fa-solid fa-building mr-1"></i>Bakı</span>');
        const stateBadge = item.cancelled ? CANCEL_BADGE : (done
            ? '<span class="text-[10px] font-bold text-gray-500 bg-gray-200 px-2 py-0.5 rounded-full"><i class="fa-solid fa-check mr-1"></i>Tamamlandı</span>'
            : '');
        const typeBadge = item.detailed ? (item.type === 'yazı'
            ? '<span class="bg-gray-500 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded shadow-sm shrink-0">YAZI</span>'
            : '<span class="bg-red-500 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded shadow-sm shrink-0">CANLI</span>') : '';
        const team = (item.crew || []).filter(n => !C.opSameName(n, opName()));
        const icon = item.kind === 'sts' || item.detailed ? C.sportIcon(item.sport) : (OP_ICON[item.kind] + ' text-indigo-600');
        const showWx = item.venue || (item.kind !== 'sts' && item.gather);
        const timeBoxes = item.start
            ? '<div class="grid grid-cols-2 gap-3">' +
                '<div class="bg-blue-50/70 border border-blue-100 rounded-xl p-2.5 text-center"><span class="text-[10px] text-blue-600 uppercase font-bold tracking-wide block mb-0.5">' + (item.kind === 'sts' ? 'Yığışma Saatı' : 'Növbə saatı') + '</span><span class="text-base font-black text-blue-900">' + C.esc(item.gather || '—') + '</span>' +
                    (item.gatherNote ? ' <span class="text-[10px] font-black text-blue-700 bg-blue-100 rounded px-1 align-middle">' + C.esc(item.gatherNote) + '</span>' : '') + '</div>' +
                '<div class="bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-center"><span class="text-[10px] text-gray-500 uppercase font-bold tracking-wide block mb-0.5">Başlama Saatı</span><span class="text-base font-black text-gray-900">' + C.esc(item.start) + '</span></div>' +
              '</div>'
            : '<div class="bg-blue-50/70 border border-blue-100 rounded-xl p-2.5 text-center"><span class="text-[10px] text-blue-600 uppercase font-bold tracking-wide block mb-0.5">' + (item.kind === 'sts' ? 'Yığışma Saatı' : 'Növbə saatı') + '</span>' +
                '<span class="text-base font-black text-blue-900">' + C.esc(item.gather || 'Göstərilməyib') + '</span>' +
                (item.gatherNote ? ' <span class="text-[10px] font-black text-blue-700 bg-blue-100 rounded px-1 align-middle">' + C.esc(item.gatherNote) + '</span>' : '') + '</div>';
        return '<div data-card="' + item.id + '" class="card-tap cursor-pointer bg-white rounded-2xl p-4 border transition relative ' + (item.cancelled ? 'is-cancelled' : done ? 'opacity-60 bg-gray-50 border-gray-200' : (today ? 'card-today' : (opts.next ? 'border-blue-200 shadow-md ring-1 ring-blue-100' : 'border-gray-100 shadow-sm'))) + '">' +
            '<div class="flex justify-between items-start mb-2 gap-2">' +
                '<div class="flex items-center flex-wrap gap-1.5 min-w-0">' +
                    '<span class="text-xs font-bold text-gray-500 whitespace-nowrap"><i class="fa-regular fa-calendar mr-1"></i>' + C.esc(C.fmtDate(item.date)) + ', ' + C.esc(C.weekday(item.date)) + '</span>' +
                    kindBadge + locBadge + stateBadge +
                '</div>' + menuHTML(item) +
            '</div>' +
            '<div class="flex items-center justify-between my-2 gap-2"><div class="flex items-center gap-2 min-w-0"><i class="fa-solid ' + icon + ' text-base"></i><h3 class="font-bold text-sm text-gray-900 leading-snug">' + C.esc(item.match) + '</h3></div>' + typeBadge + '</div>' +
            (item.venue ? '<p class="text-[11px] text-gray-500 -mt-1 mb-1"><i class="fa-solid fa-location-dot mr-1 text-gray-400"></i>' + C.esc(item.venue) + '</p>' : '') +
            (team.length || item.extra ? '<p class="text-[11px] text-gray-500 mb-1"><i class="fa-solid fa-users mr-1 text-gray-400"></i>Komanda: <span class="text-gray-700">' + C.esc(team.join(', ')) + (item.extra ? ' +' + item.extra : '') + '</span></p>' : '') +
            (item.flash ? '<p class="text-[11px] text-gray-500 mb-1"><i class="fa-solid fa-bolt mr-1 text-amber-500"></i>Matç öncəsi/sonrası: <span class="font-semibold text-gray-700">' + C.esc(item.flash) + '</span></p>' : '') +
            (showWx ? '<div class="weather text-xs text-sky-700 bg-sky-50 px-2.5 py-2 rounded-xl my-2 border border-sky-100 font-medium" data-wx="' + item.id + '">' + weatherHTML(item) + '</div>' : '') +
            '<div class="mt-3 pt-2 border-t border-gray-100">' + timeBoxes + '</div>' +
            (done || item.cancelled ? '' : dayBannerHTML(item)) +
            (!item.detailed && !done ? '<p class="text-[10px] text-indigo-500 text-center mt-2"><i class="fa-solid fa-hand-pointer mr-1"></i>Toxunun — yer, saat və digər məlumatları əlavə edin</p>' : '') +
        '</div>';
    }

    function wxRow(label, w) {
        if (!w) return '<div class="flex items-center gap-1.5 text-sky-600/80"><span class="w-16 shrink-0 text-[10px] font-bold uppercase text-sky-600">' + label + '</span><span class="text-[11px]">Proqnoz yoxdur</span></div>';
        const precip = (w.snow > 0 ? 'qar ' + w.snow + ' sm' : (w.precip > 0 ? 'yağış ' + w.precip + ' mm' : ''));
        return '<div class="flex items-start gap-1.5">' +
            '<span class="w-16 shrink-0 text-[10px] font-bold uppercase text-sky-600 pt-0.5">' + label + ' ' + C.esc(w.time) + '</span>' +
            '<div class="min-w-0 flex-1">' +
                '<div class="flex items-center gap-1.5"><i class="fa-solid ' + w.icon + '"></i><strong>' + w.temp + '°C, ' + C.esc(w.txt) + ' ' + w.emoji + '</strong></div>' +
                '<div class="text-[10px] text-sky-600 mt-0.5 flex flex-wrap gap-x-2">' +
                    '<span><i class="fa-solid fa-droplet mr-0.5"></i>Yağıntı ehtimalı ' + (w.prob != null ? w.prob : '—') + '%</span>' +
                    (precip ? '<span>' + C.esc(precip) + '</span>' : '') +
                    '<span><i class="fa-solid fa-wind mr-0.5"></i>' + w.wind + ' km/s' + (w.gust ? ' (külək zərbəsi ' + w.gust + ')' : '') + '</span>' +
                '</div>' +
            '</div>' +
        '</div>';
    }

    function weatherHTML(item) {
        const w = weatherCache[item.id];
        if (w === undefined) return '<div class="flex items-center gap-1.5"><i class="fa-solid fa-spinner fa-spin text-sky-400"></i><span>Hava proqnozu yüklənir…</span></div>';
        if (w === null || w === 'error') {
            const d = C.parseISO(item.date);
            const days = d ? (d - new Date()) / 864e5 : 0;
            const msg = w === 'error' ? 'Hava proqnozu alınmadı (internet bağlantısını yoxlayın)'
                : days > 15 ? 'Proqnoz hələ açıqlanmayıb (16 gündən uzaq tarix)'
                : days < -2 ? 'Keçmiş tarix üçün proqnoz göstərilmir'
                : 'Bu tarix və yer üçün proqnoz mövcud deyil';
            return '<div class="flex items-center gap-1.5 text-sky-600"><i class="fa-solid fa-cloud text-sky-300"></i><span>' + msg + '</span></div>';
        }
        return '<div class="flex items-center justify-between mb-1.5"><span class="text-[10px] font-bold uppercase tracking-wide text-sky-600"><i class="fa-solid fa-cloud-sun mr-1"></i>Hava proqnozu · ' + C.esc(w.city) + '</span></div>' +
            '<div class="space-y-1.5">' +
                (w.day ? wxRow('Gün ərzində', w.day) : '') +
                (item.gather ? wxRow(item.source === 'operator' && item.kind !== 'sts' ? 'Növbə' : 'Yığışma', w.gather) : '') +
                (item.start ? wxRow('Başlama', w.start) : '') +
            '</div>';
    }

    function loadWeather(items) {
        items.forEach(item => {
            if (weatherCache[item.id] !== undefined) return;
            if (item.source === 'operator' && !item.detailed && !item.venue && (item.kind === 'sts' || !item.gather)) return; // yeri bilinmir
            C.weatherForShoot(item).then(w => { weatherCache[item.id] = w; }).catch(() => { weatherCache[item.id] = 'error'; }).then(() => {
                const el = document.querySelector('[data-wx="' + item.id + '"]');
                if (el) el.innerHTML = weatherHTML(item);
            });
        });
    }


    // ---------- Nisbi tarix (təqvim günü ilə, 24 saatla yox) ----------
    function dayDiff(iso) {
        const d = C.parseISO(iso), t = C.parseISO(C.todayISO());
        if (!d || !t) return null;
        return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
    }
    function relLabel(iso) {
        const n = dayDiff(iso);
        if (n === null || n < 0) return '';
        return n === 0 ? 'Bugün' : n === 1 ? 'Sabah' : n === 2 ? 'Birigün' : n + ' gün sonra';
    }
    function dayBannerHTML(item) {
        const n = dayDiff(item.date);
        if (n === null || n < 0) return '';
        if (n === 0) return '<div class="day-banner day-banner-today">🔥 Bugün ' + (item.source === 'operator' && !item.detailed && item.kind !== 'sts' ? 'növbə' : 'çəkiliş') + ' var</div>';
        return '<div class="day-banner day-banner-future">⏳ ' + relLabel(item.date) + '</div>';
    }

    // ---------- Həftəlik təqvim ----------
    const WK_SHORT = ['B.E', 'Ç.A', 'ÇƏR', 'C.A', 'CÜM', 'ŞƏN', 'BAZ'];
    const MON_GEN = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
    function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
    function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    let weekStart = mondayOf(new Date());
    let selectedDay = null;
    function weekLabel(a, b) {
        const y = a.getFullYear() !== b.getFullYear();
        if (a.getMonth() === b.getMonth() && !y) return C.pad(a.getDate()) + ' – ' + C.pad(b.getDate()) + ' ' + MON_GEN[b.getMonth()] + ' ' + b.getFullYear();
        return C.pad(a.getDate()) + ' ' + MON_GEN[a.getMonth()] + (y ? ' ' + a.getFullYear() : '') + ' – ' + C.pad(b.getDate()) + ' ' + MON_GEN[b.getMonth()] + ' ' + b.getFullYear();
    }
    function renderWeek(mine) {
        const days = new Set(mine.filter(s => !s.cancelled).map(s => s.date));
        const today = C.todayISO();
        const end = addDays(weekStart, 6);
        const thisWeek = C.isoDate(weekStart) === C.isoDate(mondayOf(new Date()));
        $('wk-label').innerHTML = (thisWeek ? '' : '<i class="fa-solid fa-rotate-left mr-1 text-blue-600"></i>') + weekLabel(weekStart, end);
        $('wk-days').innerHTML = WK_SHORT.map((nm, i) => {
            const d = addDays(weekStart, i), iso = C.isoDate(d);
            const cls = 'wk-day' + (days.has(iso) ? ' wk-has' : '') + (iso === today ? ' wk-today' : '') + (iso === selectedDay ? ' wk-sel' : '');
            return '<button data-day="' + iso + '" class="' + cls + '" aria-pressed="' + (iso === selectedDay) + '" aria-label="' + C.esc(C.fmtDate(iso, true)) + (days.has(iso) ? ', çəkiliş var' : '') + '">' +
                '<span class="wk-name">' + nm + '</span><span class="wk-num">' + C.pad(d.getDate()) + '</span></button>';
        }).join('');
        const f = $('wk-filter');
        f.classList.toggle('hidden', !selectedDay); f.classList.toggle('flex', !!selectedDay);
        if (selectedDay) {
            const n = mine.filter(s => s.date === selectedDay).length;
            $('wk-filter-text').textContent = C.fmtDate(selectedDay, true) + (relLabel(selectedDay) ? ' · ' + relLabel(selectedDay) : '') + ' — ' + (n ? n + ' çəkiliş' : 'çəkiliş yoxdur');
        }
    }
    function bindWeek() {
        $('wk-days').addEventListener('click', e => {
            const b = e.target.closest('[data-day]');
            if (!b) return;
            selectedDay = selectedDay === b.dataset.day ? null : b.dataset.day;
            renderSchedules();
        });
        $('wk-prev').onclick = () => { weekStart = addDays(weekStart, -7); selectedDay = null; renderSchedules(); };
        $('wk-next').onclick = () => { weekStart = addDays(weekStart, 7); selectedDay = null; renderSchedules(); };
        $('wk-label').onclick = () => { weekStart = mondayOf(new Date()); selectedDay = null; renderSchedules(); };
        $('wk-all').onclick = () => { selectedDay = null; renderSchedules(); };
    }
    /** Həftəlik ekrana keçid (bildirişə toxunanda): bu həftə, bugün seçilmədən */
    function showWeekly() {
        switchTab('my');
        weekStart = mondayOf(new Date()); selectedDay = null;
        renderSchedules();
        const el = $('week-strip'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ---------- Avtomatik yenilənmə: başlama vaxtı çatanda, gecə yarısı, tətbiqə qayıdanda ----------
    let liveTimer = null, liveSig = '';
    function computeLiveSig() {
        return C.todayISO() + '|' + myShoots().filter(s => status(s) === 'completed').map(s => s.id).sort().join(',');
    }
    function scheduleLive() {
        clearTimeout(liveTimer);
        const now = Date.now();
        let next = C.parseISO(C.todayISO()); next.setDate(next.getDate() + 1); // gecə yarısı
        let at = next.getTime();
        myShoots().forEach(s => {
            const t = C.dateTime(s.date, s.start || s.gather || '23:59');
            if (t && t.getTime() > now && t.getTime() < at) at = t.getTime();
        });
        // brauzer taymerləri arxa planda gecikə bilər — ən gec 60 saniyədən bir yoxla
        liveTimer = setTimeout(liveCheck, Math.max(1000, Math.min(at - now + 500, 60000)));
    }
    function liveCheck() {
        const sig = computeLiveSig();
        if (sig !== liveSig) { liveSig = sig; renderSchedules(); if (currentTab === 'team') renderTeam(); syncNotifications(); }
        scheduleLive();
    }

    function renderSchedules() {
        const list = $('schedule-list');
        const allMineList = myShoots();
        renderWeek(allMineList);
        liveSig = computeLiveSig();
        scheduleLive();
        const mine = selectedDay ? allMineList.filter(s => s.date === selectedDay) : allMineList;
        const active = mine.filter(s => status(s) === 'active').sort((a, b) => sortKey(a) - sortKey(b));
        const done = mine.filter(s => status(s) === 'completed').sort((a, b) => sortKey(b) - sortKey(a));

        if (!mine.length && selectedDay && allMineList.length) {
            list.innerHTML = '<div class="bg-white rounded-2xl p-5 text-center border border-dashed border-gray-300">' +
                '<i class="fa-regular fa-calendar text-2xl text-gray-300 mb-1.5"></i>' +
                '<p class="text-sm font-semibold text-gray-600">' + C.esc(C.fmtDate(selectedDay, true)) + ' üçün çəkiliş yoxdur</p></div>';
        } else if (!mine.length) {
            list.innerHTML = '<div class="bg-white rounded-2xl p-6 text-center border border-dashed border-gray-300">' +
                '<i class="fa-regular fa-calendar-xmark text-3xl text-gray-300 mb-2"></i>' +
                '<p class="text-sm font-semibold text-gray-600">Hələ çəkiliş yoxdur</p>' +
                '<p class="text-xs text-gray-400 mt-1">"Qrafik yüklə" ilə Excel faylını seçin və ya "Qrafik yarat" ilə çəkilişi özünüz daxil edin.</p>' +
                '</div>';
        } else {
            const nextId = (active.find(s => !s.cancelled) || {}).id;
            let html = active.map(s => cardHTML(s, { next: s.id === nextId })).join('');
            if (done.length) {
                html += '<div class="flex items-center gap-2 pt-2"><div class="h-px bg-gray-200 flex-1"></div><span class="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Tamamlananlar (' + done.length + ')</span><div class="h-px bg-gray-200 flex-1"></div></div>';
                html += done.map(s => cardHTML(s, {})).join('');
            }
            list.innerHTML = html;
            loadWeather(active.concat(done));
        }
    }

    // ---------- Bütün komanda ----------
    function renderTeam() {
        const q = C.norm($('team-search').value);
        const list = $('team-list');
        const map = {};
        state.shoots.filter(s => (s.source === 'operator') === (team() === 'operator')).forEach(s => (s.crew || []).forEach(n => {
            const key = Object.keys(map).find(k => C.nameMatch(k, n) && C.norm(k).split(' ').length === C.norm(n).split(' ').length) || n;
            (map[key] = map[key] || []).push(s);
        }));
        let names = Object.keys(map);
        names = names.filter(n => {
            if (!q) return true;
            const role = state.people[n] || '';
            return C.norm(n).includes(q) || C.norm(role).includes(q) || map[n].some(s => C.norm(s.match).includes(q));
        }).sort((a, b) => a.localeCompare(b, 'az'));

        if (!Object.keys(map).length) {
            list.innerHTML = '<p class="text-xs text-center text-gray-400 py-8">Komanda bölgüsü Excel qrafikindən oxunur.<br>Qrafik yükləndikdən sonra burada görünəcək.</p>';
            return;
        }
        if (!names.length) { list.innerHTML = '<p class="text-xs text-center text-gray-400 py-6">Nəticə tapılmadı.</p>'; return; }

        list.innerHTML = names.map(n => {
            const role = state.people[n] || '';
            const items = map[n].slice().sort((a, b) => sortKey(a) - sortKey(b));
            const me = team() === 'operator' ? C.opSameName(n, opName()) : C.nameMatch(n, state.profile.name);
            return '<div class="bg-white p-3.5 rounded-2xl border ' + (me ? 'border-blue-200' : 'border-gray-100') + ' shadow-sm text-xs">' +
                '<div class="flex items-center gap-2.5 mb-2">' +
                    '<div class="w-8 h-8 rounded-full ' + (me ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600') + ' font-bold flex items-center justify-center text-[11px] shrink-0">' + C.esc(C.initials(n)) + '</div>' +
                    '<div class="min-w-0"><h4 class="font-bold text-gray-900 truncate">' + C.esc(n) + (me ? ' <span class="text-[9px] text-blue-600">(Siz)</span>' : '') + '</h4>' +
                    (role ? '<p class="text-[10px] text-blue-600 font-semibold">' + C.esc(role) + '</p>' : '') + '</div>' +
                    '<span class="ml-auto text-[10px] font-bold text-gray-400 shrink-0">' + items.length + (team() === 'operator' ? ' növbə' : ' çəkiliş') + '</span>' +
                '</div>' +
                '<div class="space-y-1.5">' + items.map(s => {
                    const trip = C.isTrip(s.venue);
                    const city = C.detectCity(s.venue).name;
                    const done = status(s) === 'completed';
                    const op = s.source === 'operator';
                    const time = s.start || s.gather;
                    const badge = op && !s.venue
                        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 bg-indigo-100 text-indigo-800"><i class="fa-solid ' + (OP_ICON[s.kind] || 'fa-video') + ' mr-1"></i>' + C.esc(s.kind === 'outside' ? 'Kənar' : s.opLabel) + '</span>'
                        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ' + (trip ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700') + '">' + (trip ? '<i class="fa-solid fa-bus mr-1"></i>' : '') + C.esc(city) + '</span>';
                    return '<div class="flex items-center justify-between gap-2 ' + (done || s.cancelled ? 'opacity-50' : '') + '">' +
                        '<p class="text-gray-600 min-w-0 truncate"><i class="fa-regular fa-calendar mr-1 text-gray-400"></i>' + C.esc(C.fmtDate(s.date)) + (time ? ' · ' + C.esc(time) : '') + ' — <span class="font-semibold text-gray-800' + (s.cancelled ? ' line-through' : '') + '">' + C.esc(s.match) + '</span></p>' +
                        (s.cancelled ? CANCEL_BADGE : badge) +
                    '</div>';
                }).join('') + '</div>' +
            '</div>';
        }).join('');
    }

    // ---------- Statistika ----------
    function allMine() {
        const seen = new Set();
        const op = team() === 'operator';
        return state.archive.filter(s => (s.source === 'operator') === op).concat(myShoots()).filter(s => {
            if (s.cancelled) return false;
            const k = s.date + '|' + C.norm(s.match);
            if (seen.has(k)) return false;
            seen.add(k); return true;
        });
    }
    // Rənglər yoxlanılıb (rəng korluğu ayrılması + kontrast), işıqlı və qaranlıq rejim üçün ayrıca
    const CHART = {
        light: { baku: '#2563eb', trip: '#059669', live: '#dc2626', rec: '#7c3aed', empty: '#e5e7eb', gap: '#f9fafb', bar: '#2563eb', warn: '#d97706' },
        dark: { baku: '#3b82f6', trip: '#059669', live: '#ef4444', rec: '#8b5cf6', empty: '#374151', gap: '#111827', bar: '#3b82f6', warn: '#d97706' }
    };
    function palette() { return document.documentElement.classList.contains('dark') ? CHART.dark : CHART.light; }

    function monthCounts() {
        const m = {};
        allMine().forEach(s => { const k = C.monthKey(s.date); if (k) m[k] = (m[k] || 0) + 1; });
        m[C.monthKey(C.todayISO())] = m[C.monthKey(C.todayISO())] || 0;
        return m;
    }
    // ---------- Statistika dövrü: hər işçinin öz il başlanğıcı (ilk giriş tarixi) ----------
    let statsRange = '1y';
    function addMonthsD(d, n) { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }
    function sinceDay() { const d = new Date(state.profile.since || Date.now()); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    /** Cari şəxsi il: başlanğıc tarixinin son ildönümündən bir il */
    function statsCycle() {
        const s0 = sinceDay(), today = C.parseISO(C.todayISO());
        let k = today.getFullYear() - s0.getFullYear();
        let start = addMonthsD(s0, 12 * k);
        if (start > today) start = addMonthsD(s0, 12 * (k - 1));
        if (start < s0) start = s0;
        const next = addMonthsD(start, 12);
        return { start, end: addDays(next, -1), next };
    }
    function statsWindow() {
        const cyc = statsCycle();
        if (statsRange === '1y') return { from: cyc.start, to: cyc.end, cyc };
        let from = addMonthsD(C.parseISO(C.todayISO()), statsRange === '3m' ? -3 : -6);
        if (from < cyc.start) from = cyc.start;
        return { from, to: cyc.end, cyc };
    }
    function statsItems() {
        const w = statsWindow(), a = C.isoDate(w.from), b = C.isoDate(w.to);
        return allMine().filter(s => s.date >= a && s.date <= b);
    }
    function renderStatsRange() {
        document.querySelectorAll('#stats-range [data-range]').forEach(b => {
            const on = b.dataset.range === statsRange;
            b.classList.toggle('bg-white', on); b.classList.toggle('shadow-sm', on); b.classList.toggle('text-blue-600', on);
            b.setAttribute('aria-pressed', on);
        });
        const w = statsWindow();
        $('stats-window').innerHTML = '<i class="fa-regular fa-calendar mr-1"></i>' + C.fmtDMY(C.isoDate(w.from)) + ' – ' + C.fmtDMY(C.isoDate(w.to)) +
            ' · <span class="text-gray-400">il ' + C.fmtDMY(C.isoDate(w.cyc.next)) + ' tarixində yenilənir</span>';
    }

    /** Dairəvi (donut) qrafik: seqmentlər arasında 2px boşluq, mərkəzdə cəm; seqmentə toxunanda mərkəzdə onun dəyəri */
    function donut(el, parts, centerLabel) {
        const pal = palette();
        const total = parts.reduce((a, p) => a + p.value, 0);
        const R = 44, SW = 16, CIRC = 2 * Math.PI * R, GAP = parts.filter(p => p.value).length > 1 ? 2 : 0;
        let off = 0, segs = '';
        if (!total) segs = '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="' + pal.empty + '" stroke-width="' + SW + '"/>';
        parts.forEach((p, i) => {
            if (!p.value) return;
            const len = p.value / total * CIRC;
            segs += '<circle class="donut-seg" data-i="' + i + '" cx="60" cy="60" r="' + R + '" fill="none" stroke="' + p.color + '" stroke-width="' + SW + '"' +
                ' stroke-dasharray="' + Math.max(0, len - GAP) + ' ' + (CIRC - Math.max(0, len - GAP)) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 60 60)" tabindex="0">' +
                '<title>' + C.esc(p.label) + ': ' + p.value + ' (' + Math.round(p.value / total * 100) + '%)</title></circle>';
            off += len;
        });
        el.innerHTML = '<svg viewBox="0 0 120 120" class="w-full max-w-[132px] mx-auto block" role="img" aria-label="' + C.esc(parts.map(p => p.label + ' ' + p.value).join(', ')) + '">' + segs +
            '<text x="60" y="58" text-anchor="middle" class="donut-num">' + total + '</text>' +
            '<text x="60" y="74" text-anchor="middle" class="donut-lbl">' + C.esc(centerLabel) + '</text></svg>';
        const num = el.querySelector('.donut-num'), lbl = el.querySelector('.donut-lbl');
        const reset = () => { num.textContent = total; lbl.textContent = centerLabel; el.querySelectorAll('.donut-seg').forEach(s => s.classList.remove('dim')); };
        el.querySelectorAll('.donut-seg').forEach(seg => {
            const p = parts[+seg.dataset.i];
            const show = () => {
                num.textContent = p.value; lbl.textContent = p.label;
                el.querySelectorAll('.donut-seg').forEach(s => s.classList.toggle('dim', s !== seg));
            };
            seg.addEventListener('pointerenter', show);
            seg.addEventListener('focus', show);
            seg.addEventListener('click', e => { e.stopPropagation(); show(); });
            seg.addEventListener('pointerleave', reset);
            seg.addEventListener('blur', reset);
        });
    }
    function legend(el, parts) {
        const total = parts.reduce((a, p) => a + p.value, 0);
        el.innerHTML = parts.map(p =>
            '<div class="flex items-center gap-1.5 text-[11px]"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:' + p.color + '"></span>' +
            '<span class="text-gray-600 truncate">' + C.esc(p.label) + '</span>' +
            '<span class="ml-auto font-bold text-gray-900 tabular-nums">' + p.value + '</span>' +
            '<span class="text-gray-400 tabular-nums w-8 text-right">' + (total ? Math.round(p.value / total * 100) : 0) + '%</span></div>').join('');
    }
    function monthBars(items) {
        const pal = palette(), counts = {};
        const w = statsWindow();
        for (let d = new Date(w.from.getFullYear(), w.from.getMonth(), 1); d <= w.to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) counts[C.monthKey(C.isoDate(d))] = 0;
        items.forEach(s => { const k = C.monthKey(s.date); if (k in counts) counts[k]++; });
        const keys = Object.keys(counts).sort().reverse().filter(k => counts[k] || k <= C.monthKey(C.todayISO()));
        const max = Math.max(1, ...keys.map(k => counts[k]));
        $('month-bars').innerHTML = keys.map(k =>
            '<div class="w-full flex items-center gap-2 rounded-lg px-1.5 py-1" title="' + C.monthLabel(k) + ': ' + counts[k] + ' çəkiliş">' +
                '<span class="w-24 shrink-0 text-[11px] text-gray-600">' + C.monthLabel(k) + '</span>' +
                '<span class="flex-1 h-2.5 rounded-full bg-gray-100 overflow-hidden"><span class="block h-full rounded-full" style="width:' + (counts[k] / max * 100) + '%;background:' + pal.bar + '"></span></span>' +
                '<span class="w-6 text-right text-[11px] font-bold text-gray-900 tabular-nums">' + counts[k] + '</span></div>').join('');
    }
    function updateStats() {
        renderStatsRange();
        const pal = palette();
        const items = statsItems();
        const bc = items.filter(s => s.source !== 'operator');
        const ops = items.filter(s => s.source === 'operator');
        const trips = bc.filter(s => C.isTrip(s.venue));
        const rec = bc.filter(s => s.type === 'yazı').length;
        $('stat-total').textContent = items.length;
        const doneN = items.filter(x => status(x) === 'completed').length;
        $('stat-split').textContent = doneN + ' tamamlanıb · ' + (items.length - doneN) + ' qarşıdadır';
        $('stat-ezam').textContent = new Set(trips.map(s => s.date)).size + ' gün';
        const place = [{ label: 'Bakı daxili', value: bc.length - trips.length, color: pal.baku }, { label: 'Ezamiyyət', value: trips.length, color: pal.trip }];
        const type = [{ label: 'Canlı', value: bc.length - rec, color: pal.live }, { label: 'Videoyazı', value: rec, color: pal.rec }];
        const opMode = team() === 'operator';
        $('stats-donuts').classList.toggle('hidden', opMode);
        $('stats-ezam-tile').classList.toggle('hidden', opMode);
        $('stat-total-label').textContent = opMode ? 'Ümumi növbə' : 'Ümumi çəkiliş';
        const opEl = $('stat-op');
        if (ops.length) {
            const c = k => ops.filter(s => s.kind === k).length;
            opEl.classList.remove('hidden');
            opEl.innerHTML = '<p class="text-[11px] font-bold text-indigo-700 uppercase tracking-wide mb-1.5"><i class="fa-solid fa-video mr-1"></i>Operator növbələri: ' + ops.length + '</p>' +
                '<div class="grid grid-cols-4 gap-1.5 text-center">' + [['studio', 'Studiya'], ['outside', 'Kənar'], ['sts', 'STS'], ['duty', 'Növbətçi']].map(([k, l]) =>
                    '<div class="bg-white rounded-lg py-1.5 border border-indigo-100"><p class="text-base font-black text-gray-900">' + c(k) + '</p><p class="text-[10px] text-gray-500">' + l + '</p></div>').join('') + '</div>';
        } else opEl.classList.add('hidden');
        donut($('donut-place'), place, 'çəkiliş'); legend($('legend-place'), place);
        donut($('donut-type'), type, 'yayım'); legend($('legend-type'), type);
        monthBars(items);
        $('stat-list').innerHTML = items.length ? items.sort((a, b) => sortKey(a) - sortKey(b)).map(s =>
            '<div class="flex justify-between text-[11px] text-gray-600 px-1 gap-2"><span class="truncate">' +
                (status(s) === 'completed' ? '<i class="fa-solid fa-check text-emerald-600 mr-1"></i>' : '<i class="fa-regular fa-clock text-gray-400 mr-1"></i>') +
                C.esc(C.fmtDate(s.date)) + ' — ' + C.esc(s.match) + '</span>' +
                '<span class="shrink-0 ' + (s.source === 'operator' && !s.venue ? 'text-indigo-600' : (C.isTrip(s.venue) ? 'text-emerald-700' : 'text-gray-400')) + '">' + C.esc(s.source === 'operator' && !s.venue ? s.opLabel : C.detectCity(s.venue).name) + '</span></div>'
        ).join('') : '<p class="text-[11px] text-gray-400 px-1">Bu dövrdə çəkiliş yoxdur.</p>';
    }

    // ---------- Əllə əlavə / Redaktə ----------
    function setDateField(iso) {
        const b = $('f-date'), d = C.parseISO(iso);
        b.dataset.date = d ? iso : '';
        $('f-date-day').textContent = d ? C.pad(d.getDate()) : '--';
        $('f-date-mon').textContent = d ? C.MONTHS[d.getMonth()].slice(0, 3) : '';
        $('f-date-main').textContent = d ? C.fmtDMY(iso) : 'Tarix seçin';
        $('f-date-sub').textContent = d ? C.weekday(iso) + ' · ' + C.fmtDate(iso) : '';
    }
    function clearErrors() {
        document.querySelectorAll('#edit-form .err').forEach(e => { e.classList.add('hidden'); e.textContent = ''; });
        document.querySelectorAll('#edit-form .field-error').forEach(e => e.classList.remove('field-error'));
    }
    function setError(id, msg) {
        const e = document.querySelector('#edit-form [data-err="' + id + '"]');
        if (e) { e.textContent = msg; e.classList.remove('hidden'); }
        $(id).classList.add('field-error');
    }
    function clearError(id) {
        const e = document.querySelector('#edit-form [data-err="' + id + '"]');
        if (e) { e.classList.add('hidden'); e.textContent = ''; }
        $(id).classList.remove('field-error');
    }

    function openEdit(id) {
        $('edit-form').reset();
        clearErrors();
        const item = id ? state.shoots.find(s => s.id === id) : null;
        $('edit-title').textContent = item ? 'Çəkilişi Redaktə Et' : 'Yeni Çəkiliş Əlavə Et';
        $('f-id').value = item ? item.id : '';
        setDateField(item ? item.date : C.todayISO());
        $('f-gather').value = item ? (item.gather || '') : '';
        $('f-start').value = item ? (item.start || '') : '';
        $('f-gnote').value = item ? (item.gatherNote || '') : '';
        $('f-match').value = item ? item.match : '';
        $('f-venue').value = item ? item.venue : '';
        $('f-sport').value = item ? item.sport : 'Futbol';
        $('f-type').value = item ? item.type : 'canlı';
        $('f-flash').value = item ? (item.flash || '') : '';
        const op = item && item.source === 'operator';
        // Operator komandası üçün yalnız tarix və ad məcburidir
        const relaxed = op || team() === 'operator';
        document.querySelectorAll('label[for=f-gather] .text-red-500').forEach(x => x.classList.toggle('hidden', relaxed));
        $('f-opinfo').classList.toggle('hidden', !op);
        if (op) {
            $('edit-title').textContent = 'Növbəyə məlumat əlavə et';
            $('f-opinfo').innerHTML = '<i class="fa-solid ' + (OP_ICON[item.kind] || 'fa-video') + ' mr-1"></i><strong>' + C.esc(item.opLabel) + '</strong> · operator cədvəlindən. Yer, saat və digər məlumatları əlavə edin — yeni cədvəl yüklənəndə də qalacaq.' +
                ((item.crew || []).length ? '<br><span class="text-indigo-600">Komanda: ' + C.esc(item.crew.join(', ')) + '</span>' : '');
        }
        openModal('edit-modal');
    }

    function validateForm() {
        clearErrors();
        const errs = [];
        const iso = $('f-date').dataset.date;
        if (!iso || !C.parseISO(iso)) errs.push(['f-date', 'Tarix mütləqdir — təqvimdən seçin.']);
        const gt = $('f-gather').value.trim(), st = $('f-start').value.trim();
        const editingOp = team() === 'operator' || (state.shoots.find(x => x.id === $('f-id').value) || {}).source === 'operator';
        if (!gt && !editingOp) errs.push(['f-gather', 'Yığışma saatı mütləqdir.']);
        else if (gt && !C.timePicker.isValid(gt)) errs.push(['f-gather', 'Saatı 24 saat formatında yazın (məs: 07:30).']);
        if (st && !C.timePicker.isValid(st)) errs.push(['f-start', 'Saatı 24 saat formatında yazın (məs: 15:30).']);
        if (!$('f-match').value.trim()) errs.push(['f-match', 'Çəkilişin adını daxil edin.']);
        errs.forEach(([id, msg]) => setError(id, msg));
        if (errs.length) {
            const first = $(errs[0][0]);
            first.scrollIntoView({ block: 'center', behavior: 'smooth' });
            if (first.tagName === 'INPUT') first.focus({ preventScroll: true });
            return null;
        }
        return iso;
    }

    function saveEdit(e) {
        e.preventDefault();
        const iso = validateForm();
        if (!iso) return;
        const id = $('f-id').value;
        const old = id ? state.shoots.find(s => s.id === id) : null;
        const item = Object.assign({}, old || { id: C.uid(), manual: true, crew: [] }, {
            date: iso,
            gather: $('f-gather').value.trim(),
            start: $('f-start').value.trim(),
            gatherNote: $('f-gnote').value.trim(),
            match: $('f-match').value.trim(),
            venue: $('f-venue').value.trim(),
            sport: $('f-sport').value,
            type: $('f-type').value,
            flash: $('f-flash').value.trim()
        });
        if (item.source === 'operator') item.detailed = true;
        delete item.weather; // köhnə əl ilə yazılmış hava dəyərləri artıq istifadə olunmur
        if (old) {
            if (isMine(old)) item.mine = true; // redaktə olunan çəkiliş istifadəçidə qalır
            state.shoots[state.shoots.indexOf(old)] = item;
        } else state.shoots.push(item);
        delete weatherCache[item.id];
        save();
        closeModal('edit-modal');
        refresh();
        toast(old ? 'Dəyişikliklər yadda saxlanıldı' : 'Çəkiliş əlavə olundu');
    }
    async function deleteShoot(id) {
        const item = state.shoots.find(s => s.id === id);
        if (!item) return;
        if (!(await confirmBox('"' + item.match + '" çəkilişini silmək istədiyinizə əminsiniz?'))) return;
        state.shoots = state.shoots.filter(s => s.id !== id);
        save();
        refresh();
        toast('Çəkiliş silindi');
    }

    // Tarix: müasir təqvim (X — bağla, Təsdiq et — tətbiq et)
    function bindDateField() {
        $('f-date').addEventListener('click', async () => {
            const v = await C.datePicker.open($('f-date').dataset.date);
            if (v) { setDateField(v); clearError('f-date'); }
        });
    }
    // Saat: 24 saat formatında yazmaq (məs. 1530 → 15:30) və ya təkərlə seçmək
    function bindTimeFields() {
        document.querySelectorAll('.time-input').forEach(inp => {
            inp.addEventListener('input', () => {
                const pos = inp.value.length;
                inp.value = C.timePicker.mask(inp.value);
                if (C.timePicker.isValid(inp.value)) clearError(inp.id);
            });
            inp.addEventListener('blur', () => {
                const v = inp.value.trim();
                if (/^\d{2}$/.test(v) && +v < 24) inp.value = v + ':00';
                if (inp.value && !C.timePicker.isValid(inp.value)) setError(inp.id, 'Saatı 24 saat formatında yazın (məs: 15:30).');
            });
        });
        document.querySelectorAll('[data-tp]').forEach(b => {
            b.addEventListener('click', async () => {
                const inp = $(b.dataset.tp);
                const v = await C.timePicker.open(b.dataset.title, inp.value || (inp.id === 'f-start' ? $('f-gather').value : ''));
                if (v) { inp.value = v; clearError(inp.id); }
            });
        });
        ['f-gnote', 'f-match'].forEach(id => $(id).addEventListener('input', () => { if ($(id).value.trim()) clearError(id); }));
    }

    // ---------- Qrafik yükləmə: seç → təsdiq et → oxu ----------
    function showUploadResult(kind, html) {
        const r = $('upload-result');
        const cls = { ok: 'bg-emerald-50 text-emerald-800 border border-emerald-100', warn: 'bg-amber-50 text-amber-800 border border-amber-200', err: 'bg-red-50 text-red-700 border border-red-100', info: 'bg-blue-50 text-blue-800 border border-blue-100' };
        r.className = 'text-xs rounded-xl p-3 leading-relaxed ' + (cls[kind] || cls.info);
        r.innerHTML = html;
        r.classList.remove('hidden');
    }
    function renderHistory() {
        const list = $('history-list');
        $('view-image').classList.toggle('hidden', !state.meta.image);
        if (!state.history.length) { list.innerHTML = '<p class="text-[11px] text-gray-400">Hələ heç bir qrafik təsdiqlənməyib.</p>'; return; }
        list.innerHTML = state.history.slice().reverse().map((h, i) => {
            const d = h.diff || {};
            const per = h.period ? C.fmtDMY(h.period[0]) + ' – ' + C.fmtDMY(h.period[1]) : '';
            return '<div class="border ' + (i === 0 ? 'border-blue-200 bg-blue-50' : 'border-gray-100 bg-gray-50') + ' rounded-xl p-2.5 text-[11px]">' +
                '<div class="flex justify-between items-center gap-2"><span class="font-bold text-gray-900">v' + h.version + (i === 0 ? ' · aktiv' : '') + '</span>' +
                    '<span class="flex items-center gap-1"><span class="text-gray-400">' + new Date(h.uploadedAt).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</span>' +
                    '<button data-hist-del="' + h.version + '" class="w-7 h-7 -mr-1 rounded-lg text-red-500 active:bg-red-50" aria-label="v' + h.version + ' versiyasını sil"><i class="fa-solid fa-trash-can"></i></button></span></div>' +
                '<p class="text-gray-600 break-all">' + (h.source === 'operator' ? '<span class="text-indigo-700 font-semibold">Operator · </span>' : '') + C.esc(h.fileName) + '</p>' +
                '<p class="text-gray-500">Dövr: ' + per + ' · sizin üçün ' + h.myCount + ' çəkiliş' +
                (h.prevVersion ? ' · əvvəlki (v' + h.prevVersion + ') ilə: +' + (d.added || 0) + ' / −' + (d.removed || 0) + ' / ✎' + (d.changed || 0) : '') + '</p>' +
            '</div>';
        }).join('');
    }
    async function deleteVersion(v) {
        const h = state.history.find(x => x.version === v);
        if (!h) return;
        const n = state.shoots.filter(s => s.version === v).length;
        const ok = await confirmBox('v' + v + ' (' + h.fileName + ') silinsin?' + (n ? ' Bu yükləmədən gələn ' + n + ' çəkiliş cədvəldən silinəcək.' : ''), { title: 'Yükləməni sil', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        state.shoots = state.shoots.filter(s => s.version !== v);
        state.history = state.history.filter(x => x.version !== v);
        const last = state.history[state.history.length - 1];
        state.meta = Object.assign({}, state.meta, last
            ? { version: Math.max(...state.history.map(x => x.version)), fileName: last.fileName, uploadedAt: last.uploadedAt }
            : { version: 0, fileName: null, uploadedAt: null });
        Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
        save();
        $('upload-result').classList.add('hidden');
        renderHistory();
        refresh();
        toast('v' + v + ' silindi');
        if (!state.history.length) closeModal('upload-modal');
    }

    async function clearAll() {
        const ok = await confirmBox('Həftəlik cədvəli silmək istədiyinizə əminsiniz? Statistikanız qalacaq.', { title: 'Cədvəli təmizlə', icon: 'fa-broom', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        archiveMine(state.shoots); // statistika itməsin
        state.shoots = [];
        state.people = {};
        state.history = [];
        state.meta = { version: 0, uploadedAt: null, fileName: null, image: null, cloud: state.meta.cloud };
        Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
        save();
        refresh();
        toast('Cədvəl təmizləndi');
    }

    // ---------- İlk giriş ----------
    function showOnboarding() {
        obTeam = '';
        setTeamButtons('#ob-team', '');
        setOnboardLabels('sts');
        $('ob-err').classList.add('hidden'); $('ob-team-err').classList.add('hidden');
        $('ob-name').value = state.profile.name || '';
        $('onboard').classList.remove('hidden');
        setTimeout(() => $('ob-name').focus(), 300);
    }
    let obTeam = '';
    function setTeamButtons(container, t) {
        document.querySelectorAll(container + ' [data-team]').forEach(b => {
            const on = b.dataset.team === t;
            if (container === '#ob-team') {
                b.classList.toggle('border-blue-600', on); b.classList.toggle('bg-blue-50', on);
                b.classList.toggle('border-gray-200', !on); b.classList.toggle('bg-gray-50', !on);
            } else {
                b.classList.toggle('bg-white', on); b.classList.toggle('shadow-sm', on); b.classList.toggle('text-blue-600', on);
            }
            b.setAttribute('aria-pressed', on);
        });
    }
    function nameOk(name, t) {
        const words = name.split(' ').filter(w => w.replace(/\./g, '').length > 1);
        return t === 'operator' ? words.length >= 1 : words.length >= 2;
    }
    function setOnboardLabels(t) {
        const op = t === 'operator';
        $('ob-name-label').textContent = op ? 'Adınız' : 'Soyad Ad';
        $('ob-name-hint').textContent = op ? 'Operator cədvəlində necə yazılıbsa, elə yazın (məs: Anar və ya Anar İs.).' : 'Qrafikdə necə yazılıbsa, elə yazın (məs: Məmmədov İlham).';
    }
    function submitOnboarding(e) {
        e.preventDefault();
        if (!obTeam) { $('ob-team-err').classList.remove('hidden'); }
        const name = $('ob-name').value.trim().replace(/\s+/g, ' ');
        const err = $('ob-err');
        if (!nameOk(name, obTeam || 'sts') || !obTeam) {
            if (nameOk(name, obTeam || 'sts')) return;
            err.textContent = obTeam === 'operator' ? 'Adınızı yazın (məs: Anar və ya Anar İs.).' : 'Soyadınızı və adınızı yazın (məs: Məmmədov İlham).';
            err.classList.remove('hidden');
            $('ob-name').classList.add('field-error');
            return;
        }
        err.classList.add('hidden'); $('ob-name').classList.remove('field-error');
        state.profile.name = name;
        state.profile.team = obTeam;
        state.profile.opAlias = obTeam === 'operator' ? name : '';
        save();
        $('onboard').classList.add('hidden');
        refresh();
        syncCloudSchedules();
        startCloudSync();
        initPush(true);
        ensureSince();
        autoEnableNotify();
        setTimeout(autoEnableNotify, 4000); // bildiriş icazəsi pəncərəsi cavablananda
        toast('Xoş gəldiniz, ' + (obTeam === 'operator' ? name : name.split(' ').slice(-1)[0]) + '! İndi qrafiki yükləyin.', 3500);
    }

    function openHistory() {
        $('upload-result').classList.add('hidden');
        renderHistory();
        openModal('upload-modal');
    }

    function onFileChosen(file) {
        if (!file) return;
        pendingFile = file;
        const img = isImageFile(file);
        $('cu-name').textContent = file.name;
        $('cu-meta').textContent = (img ? 'Şəkil' : /\.csv$/i.test(file.name) ? 'CSV cədvəl' : 'Excel cədvəl') + ' · ' + fileSize(file.size);
        $('cu-icon').innerHTML = '<i class="fa-solid ' + (img ? 'fa-file-image' : 'fa-file-excel') + '"></i>';
        $('cu-text').innerHTML = img
            ? 'Diqqət: şəkildən cədvəlin avtomatik oxunması <strong>hələ mövcud deyil</strong>. Təsdiq etsəniz, şəkil yalnız baxmaq üçün saxlanılacaq; çəkilişlər idxal olunmayacaq.'
            : 'Təsdiq etdikdən sonra fayl oxunacaq və yalnız <strong>' + C.esc(state.profile.name) + '</strong> adına olan çəkilişlər əsas səhifədə göstəriləcək. Eyni dövr üçün köhnə qrafik bu versiya ilə əvəzlənəcək.';
        closeModal('upload-modal');
        openModal('confirm-upload-modal');
    }
    function cancelUpload() {
        pendingFile = null;
        closeModal('confirm-upload-modal');
        toast('Yükləmə ləğv edildi — heç nə dəyişmədi');
    }

    function shootKey(s) { return s.date + '|' + C.norm(s.match); }
    function diffMine(oldList, newList) {
        const o = new Map(oldList.map(s => [shootKey(s), s]));
        const n = new Map(newList.map(s => [shootKey(s), s]));
        let added = 0, removed = 0, changed = 0;
        const details = [];
        n.forEach((s, k) => {
            const p = o.get(k);
            if (!p) { added++; details.push('➕ ' + C.fmtDMY(s.date) + ' ' + s.match); return; }
            const diffs = [];
            if ((p.gather || '') !== (s.gather || '')) diffs.push('yığışma ' + (p.gather || '—') + '→' + (s.gather || '—'));
            if ((p.start || '') !== (s.start || '')) diffs.push('başlama ' + (p.start || '—') + '→' + (s.start || '—'));
            if (C.norm(p.venue) !== C.norm(s.venue)) diffs.push('yer dəyişdi');
            if (p.type !== s.type) diffs.push('yayım növü');
            if ((p.gatherNote || '') !== (s.gatherNote || '')) diffs.push('yığışma yeri');
            if (diffs.length) { changed++; details.push('✎ ' + C.fmtDMY(s.date) + ' ' + s.match + ': ' + diffs.join(', ')); }
        });
        o.forEach((s, k) => { if (!n.has(k)) { removed++; details.push('➖ ' + C.fmtDMY(s.date) + ' ' + s.match); } });
        return { added, removed, changed, details };
    }

    function applyNewSchedule(res, fileName) {
        const dates = res.shoots.map(s => s.date).sort();
        const period = [dates[0], dates[dates.length - 1]];
        const src = res.type === 'operator' ? 'operator' : 'main';
        const sameSrc = s => (s.source || 'main') === src;
        const inPeriod = s => s.date >= period[0] && s.date <= period[1];
        // Eyni dövrün və eyni növ qrafikin əvvəlki versiyası (əllə əlavə edilənlər toxunulmur)
        const prevImported = state.shoots.filter(s => !s.manual && inPeriod(s) && sameSrc(s));
        const prevMine = prevImported.filter(isMine);
        const newMine = res.shoots.filter(isMine);
        const prevVersion = prevImported.length ? (prevImported[0].version || state.meta.version || null) : null;
        const diff = diffMine(prevMine, newMine);

        const version = (state.meta.version || 0) + 1;
        res.shoots.forEach(s => { s.version = version; });
        if (src === 'operator') {
            // Operatorun əlavə etdiyi məlumatlar (yer, başlama, qeyd, yayım, idman, flaş) yeni versiyaya köçürülür
            const keyOf = s => s.date + '|' + s.opLabel;
            const det = new Map(prevImported.filter(s => s.detailed).map(s => [keyOf(s), s]));
            res.shoots.forEach(s => {
                const o = det.get(keyOf(s));
                if (!o) return;
                ['venue', 'start', 'gatherNote', 'type', 'sport', 'flash'].forEach(k => { if (o[k]) s[k] = o[k]; });
                if (!s.gather && o.gather) s.gather = o.gather;
                s.detailed = true;
            });
        }
        // Son təsdiqlənmiş versiya həmin dövr üçün əsasdır
        state.shoots = state.shoots.filter(s => s.manual || !inPeriod(s) || !sameSrc(s)).concat(res.shoots);
        Object.keys(res.people).forEach(n => { state.people[n] = res.people[n] || state.people[n] || ''; });
        state.history.push({
            version, prevVersion, uploadedAt: Date.now(), fileName, period, source: src,
            myCount: newMine.length, total: res.shoots.length,
            diff: { added: diff.added, removed: diff.removed, changed: diff.changed },
            previous: prevImported // əvvəlki versiyanın surəti tarixçədə saxlanılır
        });
        if (state.history.length > HISTORY_MAX) state.history = state.history.slice(-HISTORY_MAX);
        state.meta = Object.assign({}, state.meta, { version, uploadedAt: Date.now(), fileName });
        Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
        save();
        return { version, period, newMine, diff, prevVersion };
    }

    async function confirmUpload() {
        const file = pendingFile;
        pendingFile = null;
        closeModal('confirm-upload-modal');
        if (!file) return;
        openModal('upload-modal');
        showUploadResult('info', '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Oxunur…');
        renderHistory();
        const name = file.name || 'fayl';
        try {
            if (isImageFile(file)) {
                state.meta.image = await resizeImage(file, 1800, 0.82);
                save();
                renderHistory();
                showUploadResult('warn', '<i class="fa-solid fa-triangle-exclamation mr-1"></i><strong>Şəkildən avtomatik oxuma hələ mövcud deyil.</strong><br>Şəkil yalnız baxmaq üçün saxlanıldı, heç bir çəkiliş idxal olunmadı. Çəkilişləri "Qrafik yarat" ilə yaza və ya qrafiki Excel (.xlsx) formatında yükləyə bilərsiniz.');
                return;
            }
            let sheets;
            if (/\.csv$/i.test(name) || file.type === 'text/csv') sheets = C.readCsv(await file.text());
            else if (/\.xls$/i.test(name)) throw new Error('Köhnə .xls formatı dəstəklənmir. Faylı Excel-də "Save As → .xlsx" kimi saxlayın.');
            else sheets = await C.readXlsx(await file.arrayBuffer());

            const op = C.parseOperatorSchedule(sheets);
            if (op && team() !== 'operator') {
                showUploadResult('warn', '<i class="fa-solid fa-circle-info mr-1"></i><strong>Bu, operatorlar cədvəlidir.</strong><br>Siz "STS heyəti" komandasındasınız, ona görə idxal edilmədi. Operatorsunuzsa, adınıza toxunub Profil → Komanda → <strong>Operator</strong> seçin.');
                return;
            }
            if (op) { handleOperatorImport(op, name); return; }
            if (team() === 'operator') {
                showUploadResult('warn', '<i class="fa-solid fa-circle-info mr-1"></i><strong>Bu, operatorlar cədvəli deyil.</strong><br>Operator komandası üçün Studiya / STS-1 / Növbətçi sütunları olan cədvəl yükləyin. STS heyətindənsinizsə, Profil → Komanda → <strong>STS heyəti</strong> seçin.');
                return;
            }
            const res = C.parseSchedule(sheets, { refYear: new Date().getFullYear() });
            if (!res.shoots.length) throw new Error(res.warnings.join(' ') || 'Cədvəldə çəkiliş tapılmadı.');

            const matched = res.shoots.filter(s => s.crew.some(n => C.nameMatch(n, state.profile.name)));
            const names = Object.keys(res.people).sort((a, b) => a.localeCompare(b, 'az'));
            if (!matched.length && names.length) {
                showUploadResult('warn', '<i class="fa-solid fa-user-xmark mr-1"></i><strong>"' + C.esc(state.profile.name) + '" adı qrafikdə tapılmadı.</strong> Qrafik hələ idxal edilmədi.<br>Adınız qrafikdə başqa cür yazılıbsa, siyahıdan özünüzü seçin:' +
                    '<div class="mt-2 max-h-56 overflow-y-auto space-y-1 pr-1">' + names.map(n =>
                        '<button data-pick-name="' + C.esc(n) + '" class="w-full text-left bg-white border border-amber-200 rounded-lg px-2.5 py-1.5 text-gray-800 active:bg-amber-100"><strong>' + C.esc(n) + '</strong>' + (res.people[n] ? ' <span class="text-gray-500">· ' + C.esc(res.people[n]) + '</span>' : '') + '</button>').join('') + '</div>');
                $('upload-result').querySelectorAll('[data-pick-name]').forEach(b => b.addEventListener('click', async () => {
                    const ok = await confirmBox('Profil adınız "' + b.dataset.pickName + '" olaraq dəyişsin və bu ada uyğun qrafik göstərilsin?', { title: 'Bu sizsiniz?', icon: 'fa-user-check', yes: 'Bəli', no: 'Xeyr' });
                    if (!ok) return;
                    state.profile.name = b.dataset.pickName;
                    if (!state.profile.role && res.people[b.dataset.pickName]) state.profile.role = res.people[b.dataset.pickName];
                    save();
                    finishImport(res, name);
                }));
                return;
            }
            if (!matched.length) {
                const crewCount = Object.keys(res.people).length;
                showUploadResult('warn', '<i class="fa-solid fa-user-xmark mr-1"></i><strong>"' + C.esc(state.profile.name) + '" adına çəkiliş tapılmadı.</strong><br>' +
                    'Qrafik <strong>idxal edilmədi</strong>, mövcud cədvəliniz dəyişməz qaldı.<br>' +
                    (crewCount ? 'Faylda ' + crewCount + ' əməkdaş və ' + res.shoots.length + ' çəkiliş var. Profil adınızın qrafikdəki yazılışla eyni olduğunu yoxlayın (adınıza toxunaraq dəyişə bilərsiniz).' : 'Faylda heyət bölgüsü (ad-soyad cədvəli) tapılmadı.'));
                return;
            }

            finishImport(res, name);
        } catch (err) {
            console.error(err);
            showUploadResult('err', '<i class="fa-solid fa-triangle-exclamation mr-1"></i>' + C.esc(err.message || 'Fayl oxunmadı') + '<br>Heç bir dəyişiklik edilmədi.');
        }
    }

    /** Operator cədvəli: girişdə yazılmış ad cədvəldə axtarılır ("Anar" və "Anar İs." fərqlidir) */
    function handleOperatorImport(op, fileName) {
        const me = opName();
        if (Object.keys(op.people).some(n => C.opSameName(n, me))) { finishImport(op, fileName); return; }
        showUploadResult('warn', '<i class="fa-solid fa-user-xmark mr-1"></i><strong>"' + C.esc(me) + '" adı operator cədvəlində tapılmadı.</strong> Cədvəl idxal edilmədi.<br>' +
            'Adınızı cədvəldə yazıldığı kimi yazın (məs: "Anar" və ya "Anar İs.") — adınıza toxunun → Profil → Ad.');
    }

    function finishImport(res, name) {
        const r = applyNewSchedule(res, name);
        const d = r.diff;
        // Uğurlu təsdiqdən sonra pəncərə bağlanır, nəticə qısa bildirişlə göstərilir
        closeModal('upload-modal');
        closeModal('confirm-modal');
        refresh();
        let msg = '✅ ' + (res.type === 'operator' ? 'Operator qrafiki' : 'Qrafik') + ' v' + r.version + ' təsdiqləndi · sizin üçün ' + r.newMine.length + (res.type === 'operator' ? ' növbə' : ' çəkiliş');
        if (r.prevVersion) msg += ' · ' + d.added + ' yeni, ' + d.changed + ' dəyişən, ' + d.removed + ' silinən';
        toast(msg, 4500);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // ---------- Bulud qrafikləri: admin yükləyir, işçilərdə avtomatik yenilənir ----------
    let cloudDocs = null;         // Firestore-dakı paylaşılan qrafiklər (son snapshot)
    let cloudConfirmed = false;   // son siyahı serverdən gəlib (keşdən yox)
    let cloudWatching = false;
    let cloudStop = null, watchUid = null;
    function startCloudSync() {
        if (cloudWatching || !C.cloud) return;
        cloudWatching = true;
        watchUid = C.cloud.status().uid;
        cloudStop = C.cloud.watchSchedules((list, fromCache) => {
            if (admDoc && !$('adm-shoots-modal').classList.contains('hidden') && admEditIdx < 0) { const nd = list.find(d => d.id === admDoc.id); if (nd && nd.uploadedAt && nd.uploadedAt !== admDoc.uploadedAt) { try { admRes = JSON.parse(nd.data); admDoc = nd; renderAdmShoots(); } catch (e) { /* */ } } }
            // İnternet yoxdursa boş/natamam siyahı gəlir — onunla heç nəyi silmə, mövcud cədvəl qalsın
            if (fromCache && cloudDocs) { list.forEach(d => { if (!cloudDocs.some(x => x.id === d.id)) cloudDocs.push(d); }); }
            else { cloudDocs = list; cloudConfirmed = !fromCache; }
            syncCloudSchedules(); renderAdminList();
        },
            err => { cloudWatching = false; cloudStop = null; console.warn('Firestore:', err && (err.code || err.message)); });
    }
    /** Giriş dəyişəndə (admin → işçi və s.) Firestore dinləyicisi kəsilir — yeni istifadəçi ilə yenidən başlat */
    function restartCloudSync() {
        if (cloudStop) { try { cloudStop(); } catch (e) { /* */ } }
        cloudStop = null; cloudWatching = false;
        startCloudSync();
    }
    /** Buluddakı yeni/yenilənmiş qrafikləri mövcud idxal məntiqi ilə (versiya, tarixçə) tətbiq edir */
    /** Statistika üçün yığcam surət (arxivdə saxlanılır) */
    function slimShoot(x) {
        const o = {};
        ['id', 'date', 'match', 'venue', 'type', 'source', 'kind', 'opLabel', 'start', 'gather', 'cloudId', 'sport', 'detailed'].forEach(k => { if (x[k] != null && x[k] !== '') o[k] = x[k]; });
        return o;
    }
    /** Mənim çəkilişlərimi arxivə köçürür: siyahıdan gizlənir, statistikada qalır */
    function archiveMine(items) {
        const add = items.filter(x => !x.cancelled && isMine(x)).map(slimShoot);
        if (!add.length) return;
        const key = x => x.date + '|' + C.norm(x.match || x.opLabel || '');
        const have = new Set(state.archive.map(key));
        add.forEach(x => { if (!have.has(key(x))) { state.archive.push(x); have.add(key(x)); } });
    }
    function syncCloudSchedules() {
        if (!cloudDocs || !state.profile.name) return;
        const applied = state.meta.cloud = state.meta.cloud || {};
        const want = team() === 'operator' ? 'operator' : 'main';
        let added = 0, removed = 0, archived = 0, changeText = '';
        // Admin buluddan silibsə, həmin qrafikdən gələn çəkilişlər də silinir (arxivdən də) — yalnız serverdən təsdiqlənmiş siyahı ilə
        if (cloudConfirmed) Object.keys(applied).forEach(id => {
            if (cloudDocs.some(d => d.id === id)) return;
            const n = state.shoots.length;
            state.shoots = state.shoots.filter(s => s.cloudId !== id);
            state.archive = state.archive.filter(s => s.cloudId !== id);
            removed += n - state.shoots.length;
            delete applied[id];
        });
        cloudDocs.filter(d => d.type === want && d.uploadedAt && applied[d.id] !== d.uploadedAt)
            .sort((a, b) => a.uploadedAt - b.uploadedAt)
            .forEach(d => {
                let res = null;
                try { res = JSON.parse(d.data); } catch (e) { return; }
                if (!res || !Array.isArray(res.shoots) || !res.shoots.length) return;
                res.people = res.people || {};
                res.shoots.forEach(s => { s.cloudId = d.id; });
                if (d.archived) {
                    // Admin "hamıda təmizlə" etdi: siyahıdan çıxır, statistikada qalır (yeni istifadəçidə də)
                    const cur = state.shoots.filter(s => s.cloudId === d.id);
                    archiveMine(cur.length ? cur : res.shoots);
                    state.shoots = state.shoots.filter(s => s.cloudId !== d.id);
                    state.meta.cloud = applied; applied[d.id] = d.uploadedAt;
                    archived++;
                    return;
                }
                const r = applyNewSchedule(res, (d.fileName || 'Bulud qrafiki') + (d.change ? ' (düzəliş)' : ''));
                // Tarixi dəyişən çəkilişin köhnə surəti dövrdən kənarda qala bilər — həmin qrafikin köhnə versiyalarını təmizlə
                state.shoots = state.shoots.filter(s => s.cloudId !== d.id || s.version === r.version);
                state.meta.cloud = applied;
                applied[d.id] = d.uploadedAt;
                added++;
                // Admin dəyişikliyi: mətni yalnız həmin çəkilişin heyətindəkilərə göstər
                if (d.change && d.change.text && (d.change.crew || []).some(n => want === 'operator' ? C.opSameName(n, opName()) : C.nameMatch(n, state.profile.name))) changeText = d.change.text;
            });
        if (!added && !removed && !archived) return;
        save();
        refresh();
        toast(changeText || (added ? '☁️ Qrafik buluddan yeniləndi' : archived ? '🧹 Admin cədvəli təmizlədi' : '☁️ Admin qrafiki buluddan sildi'), changeText ? 6000 : 3500);
    }

    // ---------- Admin ----------
    const TYPE_LABEL = { main: 'STS', operator: 'Operator' };
    let admTarget = null;         // "Yenilə" basılanda əvəzlənəcək sənəd
    function admMsg(kind, html) {
        const r = $('adm-msg');
        const cls = { ok: 'bg-emerald-50 text-emerald-800 border border-emerald-100', err: 'bg-red-50 text-red-700 border border-red-100', info: 'bg-blue-50 text-blue-800 border border-blue-100' };
        r.className = 'rounded-xl p-3 leading-relaxed ' + (cls[kind] || cls.info);
        r.innerHTML = html;
        r.classList.toggle('hidden', !html);
    }
    function openAdmin() {
        const st = C.cloud ? C.cloud.status() : {};
        $('adm-err').classList.add('hidden');
        admMsg('info', '');
        $('adm-login').classList.toggle('hidden', !!st.admin);
        $('adm-panel').classList.toggle('hidden', !st.admin);
        if (st.admin) { $('adm-who').textContent = st.email || ''; renderAdminList(); renderGhStatus(); }
        openModal('admin-modal');
        if (!st.admin) setTimeout(() => $('adm-email').focus(), 200);
    }
    function admErrText(x) {
        const c = (x && x.code) || '';
        if (c === 'cbc/not-admin') return 'Bu hesabın admin hüququ yoxdur. Hüquq serverdə (Firebase Admin SDK ilə) təyin edilməlidir.';
        if (/invalid-credential|wrong-password|user-not-found|invalid-email|missing-password/.test(c)) return 'E-poçt və ya şifrə yanlışdır.';
        if (/too-many-requests/.test(c)) return 'Çox cəhd edildi. Bir az sonra yenidən yoxlayın.';
        if (/network-request-failed|unavailable/.test(c)) return 'İnternet bağlantısı yoxdur.';
        if (/operation-not-allowed/.test(c)) return 'Firebase-də E-poçt/Şifrə ilə giriş aktiv deyil.';
        if (/permission-denied/.test(c)) return 'İcazə yoxdur: admin hüququ serverdə təsdiqlənmədi və ya Firestore qaydaları yayımlanmayıb.';
        return 'Alınmadı (' + (c || (x && x.message) || 'xəta') + ').';
    }
    async function adminLogin(e) {
        e.preventDefault();
        const email = $('adm-email').value.trim(), pass = $('adm-pass').value;
        const err = $('adm-err'), btn = $('adm-login-btn');
        err.classList.add('hidden');
        if (!email || !pass) { err.textContent = 'E-poçt və şifrəni yazın.'; err.classList.remove('hidden'); return; }
        if (!C.cloud) { err.textContent = 'Bulud modulu yüklənməyib.'; err.classList.remove('hidden'); return; }
        btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Yoxlanılır…';
        try {
            await C.cloud.adminSignIn(email, pass);
            ghToken = null;
            $('adm-pass').value = '';
            openAdmin();
            startCloudSync();
        } catch (x) {
            err.textContent = admErrText(x);
            err.classList.remove('hidden');
        } finally {
            btn.disabled = false; btn.textContent = 'Daxil ol';
        }
    }
    function renderAdminList() {
        const el = $('adm-list');
        if (!el || $('adm-panel').classList.contains('hidden')) return;
        if (!cloudDocs) { el.innerHTML = '<p class="text-[11px] text-gray-400"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Yüklənir…</p>'; return; }
        if (!cloudDocs.length) { el.innerHTML = '<p class="text-[11px] text-gray-400">Hələ paylaşılan qrafik yoxdur.</p>'; return; }
        el.innerHTML = cloudDocs.slice().sort((a, b) => String(b.period && b.period[0]).localeCompare(String(a.period && a.period[0]))).map(d => {
            const per = Array.isArray(d.period) ? C.fmtDMY(d.period[0]) + ' – ' + C.fmtDMY(d.period[1]) : '';
            const when = d.uploadedAt ? new Date(d.uploadedAt).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'göndərilir…';
            return '<div class="border border-gray-100 bg-gray-50 rounded-xl p-2.5 text-[11px]' + (d.archived ? ' opacity-60' : '') + '">' +
                '<div class="flex justify-between items-center gap-2"><span class="font-bold text-gray-900">' + (TYPE_LABEL[d.type] || '?') + ' · ' + per + '</span><span class="text-gray-400">' + when + '</span></div>' +
                '<p class="text-gray-600 break-all">' + C.esc(d.fileName || '') + ' · ' + (d.total || 0) + ' çəkiliş' + (d.archived ? ' · <strong class="text-amber-700">Arxivdə</strong>' : '') + '</p>' +
                '<div class="flex gap-2 mt-1.5">' +
                    (d.archived ? '' : '<button data-adm-open="' + C.esc(d.id) + '" class="flex-1 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-800 font-semibold"><i class="fa-solid fa-list-check mr-1"></i>Çəkilişlər</button>' +
                    '<button data-adm-upd="' + C.esc(d.id) + '" class="flex-1 py-1.5 rounded-lg bg-white border border-gray-200 text-blue-600 font-semibold"><i class="fa-solid fa-rotate mr-1"></i>Yenilə</button>') +
                    '<button data-adm-del="' + C.esc(d.id) + '" class="flex-1 py-1.5 rounded-lg bg-white border border-red-100 text-red-600 font-semibold"><i class="fa-solid fa-trash-can mr-1"></i>Sil</button>' +
                '</div></div>';
        }).join('');
    }

    // ---------- Admin: qrafikin çəkilişlərini redaktə / ləğv etmək ----------
    let admDoc = null, admRes = null, admEditIdx = -1;
    function shootLabel(x) { return C.fmtDate(x.date) + ', ' + (x.match || x.opLabel || 'Çəkiliş'); }
    function admShootMsg(kind, html) {
        const r = $('adm-shoot-msg');
        const cls = { ok: 'bg-emerald-50 text-emerald-800 border border-emerald-100', err: 'bg-red-50 text-red-700 border border-red-100', info: 'bg-blue-50 text-blue-800 border border-blue-100' };
        r.className = 'rounded-xl p-3 leading-relaxed ' + (cls[kind] || cls.info);
        r.innerHTML = html; r.classList.toggle('hidden', !html);
    }
    function openAdmShoots(id) {
        const d = (cloudDocs || []).find(x => x.id === id);
        if (!d) return;
        let res = null;
        try { res = JSON.parse(d.data); } catch (e) { /* */ }
        if (!res || !Array.isArray(res.shoots)) { admMsg('err', 'Qrafik oxunmadı.'); return; }
        admDoc = d; admRes = res; admEditIdx = -1;
        $('adm-shoots-title').innerHTML = '<i class="fa-solid fa-list-check text-blue-600 mr-1"></i>' + C.esc((TYPE_LABEL[d.type] || '') + ' · ' + C.fmtDMY(d.period[0]) + ' – ' + C.fmtDMY(d.period[1]));
        $('adm-edit').classList.add('hidden');
        admShootMsg('info', '');
        renderAdmShoots();
        openModal('adm-shoots-modal');
    }
    function renderAdmShoots() {
        const list = admRes.shoots.map((x, i) => ({ x, i })).sort((a, b) => sortKey(a.x) - sortKey(b.x));
        $('adm-shoots').innerHTML = list.map(({ x, i }) => {
            const time = [x.gather ? 'yığışma ' + x.gather : '', x.start ? 'başlama ' + x.start : ''].filter(Boolean).join(' · ');
            return '<div class="border rounded-xl p-2.5 ' + (x.cancelled ? 'border-red-200 bg-red-50/50' : 'border-gray-100 bg-gray-50') + '">' +
                '<div class="flex justify-between gap-2"><p class="font-bold text-gray-900 min-w-0' + (x.cancelled ? ' line-through' : '') + '">' + C.esc(shootLabel(x)) + '</p>' + (x.cancelled ? CANCEL_BADGE : '') + '</div>' +
                '<p class="text-gray-600">' + C.esc([time, x.venue].filter(Boolean).join(' · ') || '—') + '</p>' +
                '<p class="text-gray-400 truncate"><i class="fa-solid fa-users mr-1"></i>' + C.esc((x.crew || []).join(', ') || '—') + '</p>' +
                '<div class="flex gap-2 mt-1.5 font-semibold">' +
                    (x.cancelled ? '' : '<button data-sh-edit="' + i + '" class="flex-1 py-1.5 rounded-lg bg-white border border-gray-200 text-blue-600"><i class="fa-solid fa-pen-to-square mr-1"></i>Redaktə et</button>') +
                    '<button data-sh-cancel="' + i + '" class="flex-1 py-1.5 rounded-lg bg-white border ' + (x.cancelled ? 'border-emerald-200 text-emerald-700"><i class="fa-solid fa-rotate-left mr-1"></i>Bərpa et' : 'border-red-100 text-red-600"><i class="fa-solid fa-ban mr-1"></i>Ləğv et') + '</button>' +
                '</div></div>';
        }).join('');
    }
    function setAdmDate(iso) {
        $('adm-e-date').dataset.date = iso;
        $('adm-e-date-txt').textContent = iso ? C.fmtDMY(iso) : '—';
    }
    function admStartEdit(i) {
        const x = admRes.shoots[i];
        admEditIdx = i;
        $('adm-edit-title').textContent = shootLabel(x);
        setAdmDate(x.date || '');
        $('adm-e-gather').value = x.gather || '';
        $('adm-e-start').value = x.start || '';
        $('adm-e-venue').value = x.venue || '';
        $('adm-e-match').value = x.match || '';
        $('adm-edit').classList.remove('hidden');
        $('adm-edit').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    /** Qrafiki buluda yazır; change: işçilərə gedən bildiriş mətni və heyət */
    async function admPublishChange(text, crew) {
        const shoots = admRes.shoots;
        const dates = shoots.map(x => x.date).sort();
        const data = JSON.stringify(Object.assign({}, admRes, { shoots }));
        await C.cloud.publishSchedule(admDoc.id, {
            type: admDoc.type, period: [dates[0], dates[dates.length - 1]], fileName: admDoc.fileName || '',
            total: shoots.length, data, change: { text, crew: (crew || []).slice(0, 200) }
        });
        return notifyNow();
    }
    async function admSaveEdit(e) {
        e.preventDefault();
        const x = admRes.shoots[admEditIdx];
        if (!x) return;
        const nv = { date: $('adm-e-date').dataset.date, gather: $('adm-e-gather').value, start: $('adm-e-start').value, venue: $('adm-e-venue').value.trim(), match: $('adm-e-match').value.trim() };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nv.date)) { admShootMsg('err', 'Tarixi seçin.'); return; }
        if ((nv.gather && !C.timePicker.isValid(nv.gather)) || (nv.start && !C.timePicker.isValid(nv.start))) { admShootMsg('err', 'Saatı 24 saat formatında yazın (məs: 15:30).'); return; }
        const labels = { date: 'tarix', gather: 'yığışma', start: 'başlama', venue: 'yer', match: 'ad' };
        const show = (k, v) => k === 'date' ? C.fmtDate(v) : (v || '—');
        const parts = Object.keys(labels).filter(k => (x[k] || '') !== nv[k]).map(k => labels[k] + ' ' + show(k, x[k] || '') + ' → ' + show(k, nv[k]));
        if (!parts.length) { admShootMsg('info', 'Heç nə dəyişməyib.'); return; }
        const text = '🔄 ' + shootLabel(x) + ': ' + parts.join('; ');
        const ok = await confirmBox(text + '. Dəyişiklik hamıda yenilənəcək, heyətə bildiriş gedəcək.', { title: 'Dəyişikliyi saxla', icon: 'fa-pen-to-square', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        const backup = Object.assign({}, x);
        Object.keys(nv).forEach(k => { x[k] = nv[k]; });
        await admCommit(text, x.crew, () => Object.assign(x, backup));
    }
    async function admToggleCancel(i) {
        const x = admRes.shoots[i];
        if (!x) return;
        const cancel = !x.cancelled;
        const text = (cancel ? '❌ ' : '✅ ') + shootLabel(x) + (cancel ? ' ləğv edildi' : ' bərpa edildi');
        const ok = await confirmBox(text + '? Hamıda yenilənəcək, heyətə bildiriş gedəcək.', { title: cancel ? 'Çəkilişi ləğv et' : 'Çəkilişi bərpa et', icon: cancel ? 'fa-ban' : 'fa-rotate-left', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        if (cancel) x.cancelled = true; else delete x.cancelled;
        await admCommit(text, x.crew, () => { if (cancel) delete x.cancelled; else x.cancelled = true; });
    }
    async function admCommit(text, crew, undo) {
        admShootMsg('info', '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Göndərilir…');
        try {
            const now = await admPublishChange(text, crew);
            $('adm-edit').classList.add('hidden'); admEditIdx = -1;
            renderAdmShoots();
            admShootMsg('ok', '<i class="fa-solid fa-circle-check mr-1"></i>' + C.esc(text) + '<br>' + (now ? 'Bildiriş 1–2 dəqiqəyə heyətə gedəcək.' : 'Bildiriş planlı yoxlama ilə gedəcək (gecikə bilər).'));
        } catch (x) {
            undo();
            renderAdmShoots();
            admShootMsg('err', '<i class="fa-solid fa-triangle-exclamation mr-1"></i>' + C.esc(admErrText(x)));
        }
    }
    /** Hamıda təmizlə: qrafiklər arxivə keçir — siyahılardan gizlənir, statistikada qalır */
    async function adminArchiveAll() {
        const docs = (cloudDocs || []).filter(d => !d.archived);
        if (!docs.length) { admMsg('info', 'Təmizlənəcək qrafik yoxdur.'); return; }
        const ok = await confirmBox(docs.length + ' qrafik bütün işçilərin siyahısından silinsin? Statistikaları qalacaq. Bildiriş göndərilmir.', { title: 'Hamıda cədvəli təmizlə', icon: 'fa-broom', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        admMsg('info', '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Təmizlənir…');
        try {
            for (const d of docs) {
                await C.cloud.publishSchedule(d.id, { type: d.type, period: d.period, fileName: d.fileName || '', total: d.total || 1, data: d.data, archived: true });
            }
            admMsg('ok', '<i class="fa-solid fa-circle-check mr-1"></i>Təmizləndi: ' + docs.length + ' qrafik arxivə köçdü. İşçilərin statistikası qalır.');
        } catch (x) {
            admMsg('err', '<i class="fa-solid fa-triangle-exclamation mr-1"></i>' + C.esc(admErrText(x)));
        }
    }

    async function adminFile(file) {
        const target = admTarget;
        admTarget = null;
        if (!file) return;
        const name = file.name || 'fayl';
        admMsg('info', '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Oxunur…');
        try {
            if (isImageFile(file)) throw new Error('Şəkil buluda yüklənmir — Excel (.xlsx) faylı seçin.');
            if (/\.xls$/i.test(name)) throw new Error('Köhnə .xls formatı dəstəklənmir. Faylı Excel-də "Save As → .xlsx" kimi saxlayın.');
            const sheets = (/\.csv$/i.test(name) || file.type === 'text/csv') ? C.readCsv(await file.text()) : await C.readXlsx(await file.arrayBuffer());
            const op = C.parseOperatorSchedule(sheets);
            const res = op || C.parseSchedule(sheets, { refYear: new Date().getFullYear() });
            if (!res.shoots.length) throw new Error((res.warnings || []).join(' ') || 'Cədvəldə çəkiliş tapılmadı.');
            const type = op ? 'operator' : 'main';
            const dates = res.shoots.map(s => s.date).sort();
            const period = [dates[0], dates[dates.length - 1]];
            const old = target ? (cloudDocs || []).find(d => d.id === target) : null;
            if (old && old.type !== type) throw new Error('Bu qeyd ' + TYPE_LABEL[old.type] + ' qrafikidir — eyni növ fayl seçin.');
            const id = target || (type + '_' + period[0] + '_' + period[1]);
            const exists = (cloudDocs || []).some(d => d.id === id);
            const data = JSON.stringify({ type: res.type || '', shoots: res.shoots, people: res.people || {} });
            if (data.length > 900000) throw new Error('Qrafik çox böyükdür (' + fileSize(data.length) + ').');
            const ok = await confirmBox(TYPE_LABEL[type] + ' qrafiki · ' + C.fmtDMY(period[0]) + ' – ' + C.fmtDMY(period[1]) + ' · ' + res.shoots.length + ' çəkiliş. ' +
                (exists ? 'Buluddakı qrafik bu faylla əvəzlənsin?' : 'Bütün işçilərə göndərilsin?'),
                { title: exists ? 'Qrafiki yenilə' : 'Qrafiki paylaş', icon: 'fa-cloud-arrow-up', yes: 'Bəli', no: 'Xeyr' });
            if (!ok) { admMsg('info', ''); return; }
            admMsg('info', '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Göndərilir…');
            await C.cloud.publishSchedule(id, { type, period, fileName: name, total: res.shoots.length, data });
            const now = await notifyNow();
            admMsg('ok', '<i class="fa-solid fa-circle-check mr-1"></i>' + (exists ? 'Yeniləndi' : 'Paylaşıldı') + ': ' + C.esc(name) + ' — işçilərin tətbiqində avtomatik görünəcək.' +
                (now ? '<br><i class="fa-solid fa-bell mr-1"></i>Bildiriş 1–2 dəqiqəyə göndəriləcək.' : '<br><i class="fa-regular fa-clock mr-1"></i>Bildiriş planlı yoxlama ilə gedəcək (gecikə bilər).'));
        } catch (x) {
            console.error(x);
            admMsg('err', '<i class="fa-solid fa-triangle-exclamation mr-1"></i>' + C.esc(x && x.code ? admErrText(x) : (x.message || 'Xəta')));
        }
    }

    // ---------- Ani bildiriş: qrafik dərc olunan kimi GitHub-dakı bildiriş robotunu işə salır ----------
    const GH_DISPATCH = 'https://api.github.com/repos/Elekberoglu/cbc-sport-broadcast/actions/workflows/notify.yml/dispatches';
    let ghToken = null; // null = hələ oxunmayıb
    function ghDispatch(token) {
        return fetch(GH_DISPATCH, {
            method: 'POST',
            headers: { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
            body: JSON.stringify({ ref: 'main' })
        }).then(r => r.status === 204);
    }
    async function loadGhToken() {
        if (ghToken !== null) return ghToken;
        try { ghToken = await C.cloud.getGithubToken(); } catch (e) { ghToken = ''; }
        return ghToken;
    }
    /** true: robot dərhal işə salındı; false: 5 dəqiqəlik ehtiyat yoxlama göndərəcək */
    async function notifyNow() {
        const t = await loadGhToken();
        if (!t) return false;
        try { return await ghDispatch(t); } catch (e) { return false; }
    }
    async function renderGhStatus() {
        const el = $('adm-gh-status');
        if (!el) return;
        const t = await loadGhToken();
        el.innerHTML = t
            ? '<span class="text-emerald-700 font-semibold"><i class="fa-solid fa-circle-check mr-1"></i>Qoşulub</span> — qrafik yükləyən kimi bildiriş 1–2 dəqiqəyə gedir.'
            : 'Qoşulmayıb — bildiriş GitHub-un planlı yoxlaması ilə gedir (gecikə bilər). GitHub tokenini bura yapışdırın.';
        $('adm-gh-del').classList.toggle('hidden', !t);
    }
    async function saveGhToken() {
        const v = $('adm-gh-token').value.trim();
        const el = $('adm-gh-status');
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(v)) { el.innerHTML = '<span class="text-red-600">Token "github_pat_" ilə başlamalıdır.</span>'; return; }
        el.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Yoxlanılır…';
        let okRun = false;
        try { okRun = await ghDispatch(v); } catch (e) { okRun = false; }
        if (!okRun) { el.innerHTML = '<span class="text-red-600">Token işləmədi. Repo seçimini və "Actions: Read and write" icazəsini yoxlayın.</span>'; return; }
        try { await C.cloud.setGithubToken(v); } catch (x) { el.innerHTML = '<span class="text-red-600">' + C.esc(admErrText(x)) + '</span>'; return; }
        ghToken = v;
        $('adm-gh-token').value = '';
        renderGhStatus();
    }
    async function deleteGhToken() {
        const ok = await confirmBox('Ani bildiriş tokeni silinsin? Bildirişlər yenə gedəcək, amma gecikə bilər.', { title: 'Tokeni sil', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        try { await C.cloud.setGithubToken(''); } catch (x) { /* */ }
        ghToken = '';
        renderGhStatus();
    }

    async function adminDelete(id) {
        const d = (cloudDocs || []).find(x => x.id === id);
        if (!d) return;
        const per = Array.isArray(d.period) ? C.fmtDMY(d.period[0]) + ' – ' + C.fmtDMY(d.period[1]) : '';
        const ok = await confirmBox(TYPE_LABEL[d.type] + ' qrafiki (' + per + ') buluddan silinsin? Bütün işçilərin tətbiqindən də silinəcək.', { title: 'Qrafiki sil', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        try {
            await C.cloud.deleteSchedule(id);
            admMsg('ok', '<i class="fa-solid fa-circle-check mr-1"></i>Silindi: ' + per);
        } catch (x) {
            admMsg('err', '<i class="fa-solid fa-triangle-exclamation mr-1"></i>' + C.esc(admErrText(x)));
        }
    }
    async function adminLogout() {
        const ok = await confirmBox('Admin hesabından çıxılsın? Tətbiq adi işçi rejimində davam edəcək.', { title: 'Admin çıxışı', icon: 'fa-right-from-bracket', yes: 'Bəli', no: 'Xeyr' });
        if (!ok) return;
        try { await C.cloud.adminSignOut(); } catch (x) { console.warn(x); }
        ghToken = null;
        openAdmin();
    }


    // ---------- İl başlanğıcı (statistika üçün) ----------
    function personKey(name) { return (C.norm(name) || 'x').replace(/\s+/g, '_').slice(0, 100); }
    let sinceBusy = false;
    async function ensureSince() {
        if (!state.profile.name) return;
        if (!state.profile.since) {
            // Köhnə istifadəçi: ilk yükləmə tarixi (tarixçədən), yoxdursa bu gün
            const h = (state.history || []).map(x => x.uploadedAt).filter(Boolean);
            state.profile.since = Math.min(Date.now(), ...h);
            save();
        }
        const key = personKey(state.profile.name);
        if (state.profile.sinceKey === key || sinceBusy || !C.cloud || !C.cloud.getPerson) return;
        sinceBusy = true;
        try {
            const p = await C.cloud.getPerson(key);
            if (p && p.since) state.profile.since = p.since; // yenidən quraşdırıb: ilk tarix qalır
            else await C.cloud.createPerson(key, state.profile.name, state.profile.since);
            state.profile.sinceKey = key;
            save();
        } catch (e) { console.warn('since:', e && (e.code || e.message)); }
        finally { sinceBusy = false; }
    }

    // ---------- Push: admin cədvəli yeniləyəndə bildiriş (server göndərir) ----------
    function initPush(ask) {
        if (!C.push || !state.profile.name) return;
        C.push.init({
            team,
            name: () => (team() === 'operator' ? opName() : state.profile.name) || '',
            ask,
            onOpen: () => { startCloudSync(); showWeekly(); },
            onForeground: () => { startCloudSync(); }
        });
    }


    // ---------- CBC Sport canlı yayım (rəsmi səhifə tətbiqin içində, ünvan sətri göstərilmir) ----------
    const LIVE_URL = 'https://cbcsport.az/live/';
    function openLive() {
        if (navigator.onLine === false) { toast('İnternet bağlantısı yoxdur'); return; }
        const m = $('live-modal'), f = $('live-frame');
        $('live-loading').classList.remove('hidden');
        f.onload = () => $('live-loading').classList.add('hidden');
        f.src = LIVE_URL;
        m.classList.remove('hidden'); m.classList.add('flex');
        document.body.style.overflow = 'hidden';
    }
    function closeLive() {
        const m = $('live-modal');
        $('live-frame').src = 'about:blank'; // yayımı dayandır
        m.classList.add('hidden'); m.classList.remove('flex');
        document.body.style.overflow = '';
    }

    // ---------- Bildirişlər ----------
    async function syncNotifications() {
        const next = await C.notify.reschedule(myShoots().filter(s => !s.cancelled), state.notify.enabled);
        const el = $('notify-status');
        $('notify-toggle').checked = !!state.notify.enabled;
        if (!state.notify.enabled) { el.textContent = 'Söndürülüb'; el.className = 'text-[11px] text-amber-700/70 font-semibold mt-1.5'; return; }
        el.className = 'text-[11px] text-emerald-700 font-semibold mt-1.5';
        el.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i>Aktiv' + (next ? ' · növbəti bildiriş: ' + C.esc(C.fmtDate(C.isoDate(next))) + ', ' + C.pad(next.getHours()) + ':' + C.pad(next.getMinutes()) : ' · planlaşdırılmış bildiriş yoxdur') +
            (C.notify.isNative() ? '' : '<br><span class="text-amber-700 font-normal">Brauzer rejimində bildiriş yalnız tətbiq açıq olanda gəlir.</span>');
    }
    async function toggleNotify(e) {
        const want = e.target.checked;
        if (want) {
            // Seçim icazə pəncərəsi açılmazdan ƏVVƏL yadda saxlanır (telefon tətbiqi arxa planda bağlasa da itməsin)
            state.notify.enabled = true; state.notify.off = false;
            save();
            const ok = await C.notify.requestPermission();
            if (!ok) { state.notify.enabled = false; save(); e.target.checked = false; toast('Bildiriş icazəsi verilmədi. Telefon ayarlarından icazə verin.', 4000); return; }
            await syncNotifications();
            initPush(true);
            toast('Bildirişlər aktivdir');
        } else {
            state.notify.enabled = false; state.notify.off = true; // yalnız əllə söndürmə
            save();
            await syncNotifications();
        }
    }
    /** Xatırlatma yalnız əllə söndürülür: icazə varsa və istifadəçi söndürməyibsə, özü açılır
        (yenidən quraşdırma, çıxış/giriş, admin → adi giriş keçidlərindən sonra da) */
    async function autoEnableNotify() {
        if (!state.profile.name || state.notify.enabled || state.notify.off) return;
        if (!(await C.notify.hasPermission())) return;
        state.notify.enabled = true;
        save();
        await syncNotifications();
    }

    // ---------- Görünüş rejimi ----------
    const THEME_LABEL = { light: 'Aydın rejim', dark: 'Qaranlıq rejim', system: 'Sistem rejimi (telefona uyğun)' };
    const THEME_ICON = { light: 'fa-sun', dark: 'fa-moon', system: 'fa-circle-half-stroke' };
    const darkMQ = g.matchMedia ? g.matchMedia('(prefers-color-scheme: dark)') : null;
    function applyTheme() {
        const t = state.theme || 'system';
        const dark = t === 'dark' || (t === 'system' && darkMQ && darkMQ.matches);
        document.documentElement.classList.toggle('dark', dark);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', dark ? '#111827' : '#ffffff');
        if ($('theme-icon')) $('theme-icon').className = 'fa-solid ' + THEME_ICON[t] + ' text-sm';
        document.querySelectorAll('#theme-seg [data-theme]').forEach(b => {
            const on = b.dataset.theme === t;
            b.classList.toggle('bg-white', on);
            b.classList.toggle('shadow-sm', on);
            b.classList.toggle('text-blue-600', on);
        });
        const SB = g.Capacitor && g.Capacitor.Plugins && g.Capacitor.Plugins.StatusBar;
        if (SB) {
            try {
                SB.setStyle({ style: dark ? 'DARK' : 'LIGHT' });
                if (SB.setBackgroundColor) SB.setBackgroundColor({ color: dark ? '#111827' : '#ffffff' });
            } catch (e) { /* */ }
        }
    }
    function setTheme(t, silent) {
        state.theme = t;
        save();
        applyTheme();
        if (!silent) toast(THEME_LABEL[t]);
    }

    // ---------- Ümumi ----------
    function refresh() {
        renderProfile();
        renderSchedules();
        if (currentTab === 'team') renderTeam();
        syncNotifications();
    }
    function switchTab(tab) {
        currentTab = tab;
        $('section-my').classList.toggle('hidden', tab !== 'my');
        $('section-team').classList.toggle('hidden', tab !== 'team');
        $('tab-my').className = 'tab-btn flex-1 py-3 text-center text-sm transition ' + (tab === 'my' ? 'active-tab' : 'text-gray-500');
        $('tab-team').className = 'tab-btn flex-1 py-3 text-center text-sm transition ' + (tab === 'team' ? 'active-tab' : 'text-gray-500');
        if (tab === 'team') renderTeam();
    }

    function bind() {
        document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
        document.addEventListener('click', e => {
            const close = e.target.closest('[data-close]');
            if (close) { closeModal(close.dataset.close); return; }
            if (e.target.classList.contains('modal') && e.target.id !== 'tp-modal' && e.target.id !== 'dp-modal') {
                if (e.target.id === 'confirm-upload-modal') { cancelUpload(); return; }
                closeModal(e.target.id); return;
            }
            const m = e.target.closest('[data-menu]');
            const open = m ? $('menu-' + m.dataset.menu) : null;
            document.querySelectorAll('.menu').forEach(el => { if (el !== open) el.classList.add('hidden'); });
            if (open) { open.classList.toggle('hidden'); return; }
            const ed = e.target.closest('[data-edit]');
            if (ed) { openEdit(ed.dataset.edit); return; }
            const card = e.target.closest('[data-card]');
            if (card && !e.target.closest('[data-del]') && !e.target.closest('.menu')) { openEdit(card.dataset.card); return; }
            const del = e.target.closest('[data-del]');
            if (del) { deleteShoot(del.dataset.del); }
        });

        $('open-stats').onclick = () => { updateStats(); openModal('stats-modal'); };
        $('stats-range').addEventListener('click', e => { const b = e.target.closest('[data-range]'); if (b) { statsRange = b.dataset.range; updateStats(); } });

        // Yüklə → fayl seçimi → təsdiq pəncərəsi
        $('open-upload').onclick = () => $('schedule-input').click();
        $('pick-file').onclick = () => $('schedule-input').click();
        $('schedule-input').onchange = e => { const f = e.target.files[0]; e.target.value = ''; onFileChosen(f); };
        $('cu-ok').onclick = confirmUpload;
        $('cu-cancel').onclick = cancelUpload;
        $('cu-x').onclick = cancelUpload;
        $('version-label').onclick = openHistory;
        $('view-image').onclick = () => { $('image-view').src = state.meta.image; openModal('image-modal'); };

        $('add-shoot').onclick = () => openEdit(null);
        $('clear-all').onclick = clearAll;
        $('onboard-form').onsubmit = submitOnboarding;
        $('open-live').onclick = openLive;
        $('live-close').onclick = closeLive;
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('live-modal').classList.contains('hidden')) closeLive(); });
        bindWeek();
        $('ob-admin').onclick = openAdmin;
        $('pf-admin').onclick = () => { closeModal('profile-modal'); openAdmin(); };
        $('adm-login').onsubmit = adminLogin;
        $('adm-upload').onclick = () => { admTarget = null; $('adm-file').click(); };
        $('adm-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; adminFile(f); };
        $('adm-list').addEventListener('click', e => {
            const o = e.target.closest('[data-adm-open]'); if (o) { openAdmShoots(o.dataset.admOpen); return; }
            const u = e.target.closest('[data-adm-upd]'); if (u) { admTarget = u.dataset.admUpd; $('adm-file').click(); return; }
            const d = e.target.closest('[data-adm-del]'); if (d) adminDelete(d.dataset.admDel);
        });
        $('adm-logout').onclick = adminLogout;
        $('adm-archive').onclick = adminArchiveAll;
        $('adm-edit').onsubmit = admSaveEdit;
        $('adm-e-date').onclick = async () => { const v = await C.datePicker.open($('adm-e-date').dataset.date); if (v) setAdmDate(v); };
        document.querySelectorAll('.adm-time').forEach(inp => {
            inp.addEventListener('input', () => { inp.value = C.timePicker.mask(inp.value); });
            inp.addEventListener('blur', () => { const v = inp.value.trim(); if (/^\d{2}$/.test(v) && +v < 24) inp.value = v + ':00'; });
        });
        document.querySelectorAll('[data-adm-tp]').forEach(btn => btn.addEventListener('click', async () => {
            const inp = $(btn.dataset.admTp);
            const v = await C.timePicker.open(btn.dataset.title, inp.value || (inp.id === 'adm-e-start' ? $('adm-e-gather').value : ''));
            if (v) inp.value = v;
        }));
        $('adm-e-cancel').onclick = () => { $('adm-edit').classList.add('hidden'); admEditIdx = -1; };
        $('adm-shoots').addEventListener('click', e => {
            const ed = e.target.closest('[data-sh-edit]'); if (ed) { admStartEdit(+ed.dataset.shEdit); return; }
            const c = e.target.closest('[data-sh-cancel]'); if (c) admToggleCancel(+c.dataset.shCancel);
        });
        $('adm-gh-save').onclick = saveGhToken;
        $('adm-gh-del').onclick = deleteGhToken;
        document.querySelectorAll('#ob-team [data-team]').forEach(b => b.addEventListener('click', () => { obTeam = b.dataset.team; setTeamButtons('#ob-team', obTeam); setOnboardLabels(obTeam); $('ob-team-err').classList.add('hidden'); }));
        document.querySelectorAll('#pf-team [data-team]').forEach(b => b.addEventListener('click', () => {
            state.profile.team = b.dataset.team;
            state.profile.opAlias = b.dataset.team === 'operator' ? state.profile.name : '';
            save(); applyTeamUI(); refresh(); syncCloudSchedules(); if (C.push) C.push.save();
            toast(b.dataset.team === 'operator' ? 'Komanda: Operator' : 'Komanda: STS heyəti');
        }));
        $('ob-name').addEventListener('input', () => { $('ob-err').classList.add('hidden'); $('ob-name').classList.remove('field-error'); });
        $('history-list').addEventListener('click', e => { const b = e.target.closest('[data-hist-del]'); if (b) deleteVersion(+b.dataset.histDel); });
        $('edit-form').onsubmit = saveEdit;
        bindDateField();
        bindTimeFields();

        $('team-search').addEventListener('input', renderTeam);

        $('avatar-btn').onclick = () => $('avatar-input').click();
        $('avatar-input').onchange = async e => {
            const f = e.target.files[0];
            e.target.value = '';
            if (!f) return;
            try { state.profile.avatar = await resizeImage(f, 256, 0.85); save(); renderProfile(); }
            catch (err) { toast('Şəkil oxunmadı'); }
        };
        const openProfile = focusId => { $('pf-name').value = state.profile.name; $('pf-role').value = state.profile.role; openModal('profile-modal'); setTimeout(() => $(focusId).focus(), 150); };
        $('profile-btn').onclick = () => openProfile('pf-name');
        $('role-btn').onclick = () => openProfile('pf-role');
        $('profile-form').onsubmit = e => {
            e.preventDefault();
            if (!$('pf-name').value.trim()) { $('pf-name').focus(); return; }
            state.profile.name = $('pf-name').value.trim().replace(/\s+/g, ' ');
            state.profile.role = $('pf-role').value.trim();
            state.profile.opAlias = team() === 'operator' ? state.profile.name : '';
            save(); closeModal('profile-modal'); refresh();
            ensureSince(); if (C.push) C.push.save();
            toast('Profil yeniləndi');
        };
        $('logout').onclick = async () => {
            const ok = await confirmBox('Çıxış etmək istəyirsiniz? Profiliniz və cədvəliniz bu telefondan silinəcək.', { title: 'Çıxış', icon: 'fa-right-from-bracket', yes: 'Bəli', no: 'Xeyr' });
            if (!ok) return;
            if (C.push) C.push.unregister(); // bu cihaz artıq cədvəl bildirişi almasın
            const theme = state.theme, notifyPref = state.notify;
            state = defaultState();
            state.theme = theme;
            state.notify = notifyPref; // xatırlatma ayarı çıxışla sönmür
            save();
            Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
            closeModal('profile-modal');
            switchTab('my');
            refresh();
            showOnboarding();
        };
        $('remove-avatar').onclick = () => { state.profile.avatar = null; save(); renderProfile(); toast('Profil şəkli silindi'); };

        $('notify-toggle').addEventListener('change', toggleNotify);

        const order = ['light', 'dark', 'system'];
        if ($('theme-btn')) $('theme-btn').onclick = () => setTheme(order[(order.indexOf(state.theme || 'system') + 1) % 3]);
        g.addEventListener('resize', fitName);
        document.querySelectorAll('#theme-seg [data-theme]').forEach(b => { b.onclick = () => setTheme(b.dataset.theme); });
        if (darkMQ) {
            const onSys = () => { if ((state.theme || 'system') === 'system') applyTheme(); };
            darkMQ.addEventListener ? darkMQ.addEventListener('change', onSys) : darkMQ.addListener(onSys);
        }

        // Statusları dəqiqədə bir yenilə; tətbiqə qayıdanda da
        setInterval(renderSchedules, 60 * 1000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
        // Android geri düyməsi: açıq pəncərəni bağla
        const App = g.Capacitor && g.Capacitor.Plugins && g.Capacitor.Plugins.App;
        if (App && App.addListener) {
            App.addListener('backButton', () => {
                if (!$('live-modal').classList.contains('hidden')) { closeLive(); return; }
                if (C.timePicker.isOpen()) { C.timePicker.close(); return; }
                if (C.datePicker.isOpen()) { C.datePicker.close(); return; }
                const open = Array.from(document.querySelectorAll('.modal')).reverse().find(m => !m.classList.contains('hidden'));
                if (open) { if (open.id === 'confirm-upload-modal') cancelUpload(); else closeModal(open.id); }
                else if (currentTab !== 'my') switchTab('my'); else App.exitApp();
            });
        }
    }

    function renderCloudStatus(st) {
        const el = $('cloud-status');
        if (!el) return;
        const txt = { idle: 'Bulud: gözləyir', connecting: 'Bulud: qoşulur…', online: st.admin ? 'Bulud: qoşulub (admin)' : 'Bulud: qoşulub (anonim giriş)', error: 'Bulud: qoşulmadı (' + (st.error || 'xəta') + ') · açar …' + String((g.CBC_FIREBASE_CONFIG || {}).apiKey || '').slice(-4), disabled: 'Bulud: konfiqurasiya yoxdur' }[st.state] || 'Bulud: —';
        el.innerHTML = '<i class="fa-solid ' + (st.state === 'online' ? 'fa-cloud text-emerald-500' : 'fa-cloud') + ' mr-1"></i>' + C.esc(txt);
        if ($('pf-admin')) $('pf-admin').textContent = st.admin ? 'Admin paneli' : 'Admin girişi';
    }

    function init() {
        bind();
        // Firebase: arxa planda anonim giriş (tətbiqin işini bloklamır)
        if (C.cloud) {
            C.cloud.onStatus(renderCloudStatus);
            C.cloud.onStatus(st => { if (st.state === 'online' && st.uid && (st.uid !== watchUid || !cloudWatching)) restartCloudSync(); if (st.state === 'online') ensureSince(); });
            C.cloud.init().then(startCloudSync).catch(e => console.warn('Firebase:', e && (e.code || e.message)));
            initPush(true);
            g.addEventListener('online', () => { if (C.cloud.status().state !== 'online') C.cloud.init().then(startCloudSync).catch(() => {}); else startCloudSync(); });
        }
        applyTheme();
        refresh();
        ensureSince();
        // Tətbiqə qayıdanda (fon → ön plan) statusları və tarixləri yenidən hesabla
        document.addEventListener('visibilitychange', () => { if (!document.hidden) { liveCheck(); autoEnableNotify(); } });
        const CapApp = g.Capacitor && g.Capacitor.Plugins && g.Capacitor.Plugins.App;
        if (CapApp && CapApp.addListener) CapApp.addListener('resume', () => { liveCheck(); autoEnableNotify(); });
        autoEnableNotify();
        if (!state.profile.name) showOnboarding();
        else if (/[?&]view=week\b/.test(location.search)) showWeekly(); // veb bildirişinə toxunanda
        const SS = g.Capacitor && g.Capacitor.Plugins && g.Capacitor.Plugins.SplashScreen;
        if (SS) setTimeout(() => SS.hide(), 300);
        if ('serviceWorker' in navigator && !(g.Capacitor && g.Capacitor.isNativePlatform && g.Capacitor.isNativePlatform()) && location.protocol === 'https:') {
            navigator.serviceWorker.register('sw.js').catch(() => {});
        }
    }

    document.addEventListener('DOMContentLoaded', init);
})(window);
