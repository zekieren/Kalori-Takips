import React, { useState, useEffect, useRef, useMemo } from 'react';

import { Camera, Plus, Settings, Utensils, X, ChevronLeft, Save, Trash2, Target, Flame, PieChart, AlertCircle, Loader2, Key, Droplet, FileText, Calendar, Mail, Lock, LogOut, UserPlus } from 'lucide-react';

import { initializeApp } from 'firebase/app';

import { getAuth, signInAnonymously, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';

import { getFirestore, collection, addDoc, query, where, onSnapshot, deleteDoc, doc, orderBy, serverTimestamp, setDoc, getDoc } from 'firebase/firestore';

import { __firebase_config, __app_id, GEMINI_API_KEY } from './config.js';



// --- Firebase Kurulumu ---

const firebaseConfig = JSON.parse(__firebase_config);

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);

const db = getFirestore(app);

// App ID'yi güvenli bir şekilde al

const APP_ID = __app_id;



// --- Yardımcı Fonksiyonlar ---

const fileToBase64 = (file) => {

  return new Promise((resolve, reject) => {

    const reader = new FileReader();

    reader.readAsDataURL(file);

    reader.onload = () => {

        let encoded = reader.result.toString().replace(/^data:(.*,)?/, '');

        if ((encoded.length % 4) > 0) {

            encoded += '='.repeat(4 - (encoded.length % 4));

        }

        resolve(encoded);

    };

    reader.onerror = error => reject(error);

  });

};



// Gemini API Çağrısı

const analyzeImageWithGemini = async (base64Image) => {

  const prompt = `Bu yemek fotoğrafını çok detaylı analiz et. Fotoğraftaki yemeğin tam olarak ne olduğunu, porsiyon miktarını (gram cinsinden), içindeki tüm malzemeleri ve pişirme yöntemini dikkate al. 

ÖNEMLİ: Kalori hesabı ÇOK DOĞRU olmalı. Her malzemenin kalori değerini, porsiyon büyüklüğünü ve pişirme yöntemini (kızartma, ızgara, haşlama vb.) dikkate alarak gerçekçi bir kalori hesabı yap. Örneğin bir porsiyon İskender (200g döner, 150g pide, 100g yoğurt, 50g tereyağı) yaklaşık 800-1000 kalori olabilir. 

Makro besin değerlerini de çok doğru hesapla:
- Protein: gram cinsinden
- Karbonhidrat: gram cinsinden  
- Yağ: gram cinsinden

Yanıtı SADECE geçerli bir JSON formatında ver, markdown kullanma. Format şöyle olmalı: {"name": "Yemek Adı - Porsiyon Miktarı", "calories": 850, "protein": 45, "carbohydrates": 75, "fat": 35}. 

Eğer fotoğrafta yemek yoksa veya tanımlanamıyorsa calories 0 döndür. Kalori hesabı gerçekçi ve doğru olmalı. Türkçe yanıt ver.`;



  // Model adı: gemini-2.0-flash-exp (görüntü analizi destekliyor)

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key=${GEMINI_API_KEY}`, {

    method: 'POST',

    headers: { 'Content-Type': 'application/json' },

    body: JSON.stringify({

      contents: [{

        parts: [

          { text: prompt },

          { inline_data: { mime_type: 'image/jpeg', data: base64Image } }

        ]

      }]

    })

  });



  if (!response.ok) {

    const errorData = await response.json();

    const errorMessage = errorData.error?.message || 'Gemini API hatası';

    // Quota hatası kontrolü

    if (errorMessage.includes('quota') || errorMessage.includes('Quota exceeded') || errorMessage.includes('limit: 0')) {

      throw new Error('Gemini API günlük kullanım limiti dolmuş. Lütfen 24 saat sonra tekrar deneyin veya Google AI Studio\'dan yeni bir API anahtarı oluşturun. Ücretsiz tier günlük sınırlı istek yapabilir.');

    }

    throw new Error(errorMessage);

  }



  const data = await response.json();

  try {

    let textResponse = data.candidates[0].content.parts[0].text;

    // Temizlik: Markdown kod bloklarını ve olası fazlalıkları kaldır

    textResponse = textResponse.replace(/```json/g, '').replace(/```/g, '').trim();

    const jsonStartIndex = textResponse.indexOf('{');

    const jsonEndIndex = textResponse.lastIndexOf('}');

    if (jsonStartIndex !== -1 && jsonEndIndex !== -1) {

        textResponse = textResponse.substring(jsonStartIndex, jsonEndIndex + 1);

    }

    return JSON.parse(textResponse);

  } catch (e) {

    console.error("AI Yanıtı ayrıştırılamadı:", data, e);

    throw new Error("Yapay zeka yanıtı anlaşılamadı. Lütfen tekrar deneyin veya manuel girin.");

  }

};





// --- Ana Uygulama Bileşeni ---

export default function App() {

  const [user, setUser] = useState(null);

  const [view, setView] = useState('dashboard'); // dashboard, addMeal, settings, reports

  const [meals, setMeals] = useState([]);

  const [allMeals, setAllMeals] = useState([]); // Tüm öğünler (raporlar için)

  const [loading, setLoading] = useState(true);

  const [userData, setUserData] = useState({ 
    userName: '', 
    dailyGoal: 2000, 
    dailyGoalMin: null, 
    dailyGoalMax: null,
    waterGoal: 3.5,
    waterGoalMin: null,
    waterGoalMax: null,
    waterIntake: 0,
    lastWaterResetDate: null,
    proteinGoal: 150,
    carbsGoal: 250,
    fatGoal: 65
  });



  // Auth ve Veri Dinleme

  useEffect(() => {

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {

      if (currentUser) {

        setUser(currentUser);

        const userDocRef = doc(db, 'artifacts', APP_ID, 'users', currentUser.uid);

        try {

            const userSnap = await getDoc(userDocRef);

            if (userSnap.exists()) {

            const data = userSnap.data();
            const today = new Date().toDateString();
            const lastResetDate = data.lastWaterResetDate || null;
            
            // Eğer son sıfırlama bugün değilse, su takibini sıfırla
            let waterIntake = data.waterIntake || 0;
            if (lastResetDate !== today) {
              waterIntake = 0;
              // Su takibini sıfırla
              setDoc(userDocRef, { 
                waterIntake: 0, 
                lastWaterResetDate: today 
              }, { merge: true });
            }
            
            setUserData({
              userName: data.userName || '',
              dailyGoal: data.dailyGoal || 2000,
              dailyGoalMin: data.dailyGoalMin || null,
              dailyGoalMax: data.dailyGoalMax || null,
              waterGoal: data.waterGoal || 3.5,
              waterGoalMin: data.waterGoalMin || null,
              waterGoalMax: data.waterGoalMax || null,
              waterIntake: waterIntake,
              lastWaterResetDate: today,
              proteinGoal: data.proteinGoal || 150,
              carbsGoal: data.carbsGoal || 250,
              fatGoal: data.fatGoal || 65
            });

            } else {

            const today = new Date().toDateString();
            const defaultData = { 
              userName: '', 
              dailyGoal: 2000, 
              dailyGoalMin: null, 
              dailyGoalMax: null,
              waterGoal: 3.5,
              waterGoalMin: null,
              waterGoalMax: null,
              waterIntake: 0,
              lastWaterResetDate: today,
              proteinGoal: 150,
              carbsGoal: 250,
              fatGoal: 65
            };
            await setDoc(userDocRef, defaultData);

            setUserData(defaultData);

            }

        } catch (error) {

            console.error("Kullanıcı verisi çekme hatası:", error);

            // Hata olsa bile varsayılan değerlerle devam et
            const today = new Date().toDateString();
            setUserData({ 
              userName: '', 
              dailyGoal: 2000, 
              dailyGoalMin: null, 
              dailyGoalMax: null,
              waterGoal: 3.5,
              waterGoalMin: null,
              waterGoalMax: null,
              waterIntake: 0,
              lastWaterResetDate: today,
              proteinGoal: 150,
              carbsGoal: 250,
              fatGoal: 65
            });

            setLoading(false);

        }

      } else {

        setUser(null);

        setLoading(false);

      }

    });

    return () => unsubscribeAuth();

  }, []);



  useEffect(() => {

    if (!user) return;

    

    const q = query(

        collection(db, 'artifacts', APP_ID, 'users', user.uid, 'meals'), 

        orderBy('createdAt', 'desc')

    );



    const unsubscribeMeals = onSnapshot(q, (snapshot) => {

      const today = new Date().toDateString();

      const loadedMeals = snapshot.docs

        .map(doc => ({ id: doc.id, ...doc.data() }))

        .filter(meal => meal.createdAt?.toDate().toDateString() === today); // Sadece bugünü göster

      setMeals(loadedMeals);

      setLoading(false);

    }, (error) => {

        console.error("Veri dinleme hatası:", error);

        console.error("Hata detayı:", error.code, error.message);

        // Hata olsa bile loading'i kapat ve boş liste göster

        setMeals([]);

        setLoading(false);

    });

    return () => unsubscribeMeals();

  }, [user]);



  // Tüm öğünleri çek (raporlar için)

  useEffect(() => {

    if (!user) return;

    

    const q = query(

        collection(db, 'artifacts', APP_ID, 'users', user.uid, 'meals'), 

        orderBy('createdAt', 'desc')

    );



    const unsubscribeAllMeals = onSnapshot(q, (snapshot) => {

      const loadedMeals = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

      setAllMeals(loadedMeals);

    }, (error) => {

        console.error("Tüm öğünler çekme hatası:", error);

    });

    return () => unsubscribeAllMeals();

  }, [user]);



  const totalCalories = useMemo(() => meals.reduce((acc, meal) => acc + (parseInt(meal.calories) || 0), 0), [meals]);

  const totalProtein = useMemo(() => meals.reduce((acc, meal) => acc + (parseFloat(meal.protein) || 0), 0), [meals]);

  const totalCarbs = useMemo(() => meals.reduce((acc, meal) => acc + (parseFloat(meal.carbohydrates) || 0), 0), [meals]);

  const totalFat = useMemo(() => meals.reduce((acc, meal) => acc + (parseFloat(meal.fat) || 0), 0), [meals]);

  

  // Kalori hedefi hesaplama (aralık veya tek değer)

  const getCalorieGoal = () => {

    if (userData.dailyGoalMin && userData.dailyGoalMax) {

      return (userData.dailyGoalMin + userData.dailyGoalMax) / 2;

    }

    return userData.dailyGoal || 2000;

  };



  const calorieGoal = getCalorieGoal();

  const remainingCalories = Math.max(0, calorieGoal - totalCalories);

  const progressPercentage = Math.min(100, (totalCalories / calorieGoal) * 100);



  const handleSaveSettings = async (newSettings) => {

    console.log("handleSaveSettings çağrıldı, user:", user);

    if (!user) {

      console.error("User yok!");

      alert("Kullanıcı girişi yapılmamış. Lütfen sayfayı yenileyin.");

      return;

    }

    try {

      console.log("Firestore'a kaydediliyor...", newSettings);

      await setDoc(doc(db, 'artifacts', APP_ID, 'users', user.uid), newSettings, { merge: true });

      console.log("Firestore'a kaydedildi, state güncelleniyor...");

      setUserData(prev => ({ ...prev, ...newSettings }));

      console.log("State güncellendi, dashboard'a geçiliyor...");

      setView('dashboard');

      console.log("Başarıyla tamamlandı!");

    } catch (error) {

      console.error("Ayarlar kaydetme hatası:", error);

      alert("Ayarlar kaydedilirken bir hata oluştu: " + error.message);

      throw error; // SettingsView'deki catch bloğunun çalışması için

    }

  };



  if (loading) {

    return <div className="h-screen flex items-center justify-center bg-emerald-50 text-emerald-600"><Loader2 className="animate-spin w-10 h-10" /></div>;

  }



  // Kullanıcı giriş yapmamışsa login ekranını göster

  if (!user) {

    return <LoginView />;

  }



  return (

    <div className="min-h-screen bg-gray-50 text-gray-800 font-sans">

      {/* Üst Bar */}

      <header className="bg-white p-4 shadow-sm sticky top-0 z-10 flex justify-between items-center">

        <h1 className="text-xl font-bold bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent flex items-center gap-2">

          <Flame className="text-emerald-500" fill="currentColor" size={24} />

          Kalori Takipçim

        </h1>

        <div className="flex gap-2">
          <button onClick={() => setView('reports')} className="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition">
            <FileText size={24} />
          </button>
          <button onClick={() => setView('settings')} className="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition">
            <Settings size={24} />
          </button>
          <button 
            onClick={async () => {
              try {
                await signOut(auth);
              } catch (error) {
                console.error("Çıkış hatası:", error);
                alert("Çıkış yapılırken bir hata oluştu: " + error.message);
              }
            }} 
            className="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition"
            title="Çıkış Yap"
          >
            <LogOut size={24} />
          </button>
        </div>

      </header>



      <main className="max-w-md mx-auto p-4 pb-24">

        {view === 'dashboard' && (

          <Dashboard

            meals={meals}

            totalCalories={totalCalories}

            remainingCalories={remainingCalories}

            progressPercentage={progressPercentage}

            calorieGoal={calorieGoal}

            userData={userData}

            totalProtein={totalProtein}

            totalCarbs={totalCarbs}

            totalFat={totalFat}

            onAddMeal={() => setView('addMeal')}

            user={user}

            onUpdateWater={async (amount) => {
              const today = new Date().toDateString();
              // Bugünkü su takibini kaydet
              await handleSaveSettings({ 
                waterIntake: amount,
                lastWaterResetDate: today
              });
              // Günlük su kaydını da oluştur/güncelle
              if (user) {
                const todayDate = new Date();
                todayDate.setHours(0, 0, 0, 0);
                const waterRecordRef = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'waterRecords', todayDate.toISOString().split('T')[0]);
                await setDoc(waterRecordRef, {
                  date: todayDate,
                  amount: amount,
                  updatedAt: serverTimestamp()
                }, { merge: true });
              }
            }}

          />

        )}



        {view === 'addMeal' && (

          <AddMealView

            onClose={() => setView('dashboard')}

            userId={user?.uid}

          />

        )}



        {view === 'settings' && (

          <SettingsView

            onClose={() => setView('dashboard')}

            currentSettings={userData}

            onSave={handleSaveSettings}

          />

        )}



        {view === 'reports' && (

          <ReportsView

            onClose={() => setView('dashboard')}

            allMeals={allMeals}

            userId={user?.uid}

          />

        )}

      </main>



      {/* Alt Navigasyon (Sadece Dashboard'da göster) */}

      {view === 'dashboard' && (

        <div className="fixed bottom-6 left-0 right-0 flex justify-center pointer-events-none">

            <button

              onClick={() => setView('addMeal')}

              className="pointer-events-auto bg-gradient-to-r from-emerald-500 to-teal-600 text-white p-4 rounded-full shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 flex items-center gap-2 font-semibold"

            >

              <Plus size={28} />

              Öğün Ekle

            </button>

        </div>

      )}

    </div>

  );

}



// --- Dashboard Bileşeni ---

function Dashboard({ meals, totalCalories, remainingCalories, progressPercentage, calorieGoal, userData, totalProtein, totalCarbs, totalFat, onAddMeal, user, onUpdateWater }) {

  const deleteMeal = async (mealId) => {

      if (confirm("Bu öğünü silmek istediğine emin misin?")) {

          await deleteDoc(doc(db, 'artifacts', APP_ID, 'users', user.uid, 'meals', mealId));

      }

  }

  

  const getWaterGoal = () => {

    if (userData.waterGoalMin && userData.waterGoalMax) {

      return (userData.waterGoalMin + userData.waterGoalMax) / 2;

    }

    return userData.waterGoal || 3.5;

  };

  

  const waterGoal = getWaterGoal();

  const waterProgress = Math.min(100, ((userData.waterIntake || 0) / waterGoal) * 100);

  const addWater = (amount) => {

    const newAmount = (userData.waterIntake || 0) + amount;

    onUpdateWater(newAmount);

  };



  return (

    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* Kullanıcı İsmi */}

      {userData.userName && (

        <div className="bg-white rounded-2xl p-4 shadow-sm border border-emerald-50">

          <h2 className="text-lg font-semibold text-gray-800">Merhaba, {userData.userName}! 👋</h2>

        </div>

      )}



      {/* Özet Kartı */}

      <div className={`bg-white rounded-3xl p-6 shadow-sm border ${totalCalories > calorieGoal ? 'border-red-200' : totalCalories < calorieGoal * 0.5 ? 'border-orange-200' : 'border-emerald-50'}`}>

        <div className="flex justify-between items-center mb-4">

            <div>

                <h2 className="text-gray-500 font-medium">Bugünkü Özet</h2>

                <div className={`text-3xl font-bold ${totalCalories > calorieGoal ? 'text-red-600' : totalCalories < calorieGoal * 0.5 ? 'text-orange-600' : 'text-gray-800'}`}>

                  {totalCalories} <span className="text-sm font-normal text-gray-500">kcal</span>

                </div>

            </div>

            <div className="text-right">

                <h2 className="text-gray-500 font-medium">Kalan</h2>

                <div className={`text-3xl font-bold ${remainingCalories < 0 ? 'text-red-500' : remainingCalories > calorieGoal * 0.5 ? 'text-emerald-600' : 'text-orange-600'}`}>

                    {remainingCalories < 0 ? `+${Math.abs(remainingCalories)}` : remainingCalories} <span className="text-sm font-normal text-gray-500">kcal</span>

                </div>

            </div>

        </div>



        {/* Uyarı Mesajları */}

        {totalCalories > calorieGoal && (

          <div className="mb-4 bg-red-50 text-red-700 p-3 rounded-xl text-sm flex items-start gap-2 border border-red-200">

            <AlertCircle size={18} className="shrink-0 mt-0.5" />

            <div>

              <p className="font-semibold">Günlük kalori hedefini aştınız!</p>

              <p className="text-xs mt-1">Hedefinizden {Math.abs(remainingCalories)} kcal fazla aldınız.</p>

            </div>

          </div>

        )}

        {totalCalories < calorieGoal * 0.5 && totalCalories > 0 && (

          <div className="mb-4 bg-orange-50 text-orange-700 p-3 rounded-xl text-sm flex items-start gap-2 border border-orange-200">

            <AlertCircle size={18} className="shrink-0 mt-0.5" />

            <div>

              <p className="font-semibold">Çok az kalori aldınız!</p>

              <p className="text-xs mt-1">Hedefinizin %50'sinden az. Sağlıklı beslenme için yeterli kalori alın.</p>

            </div>

          </div>

        )}



        {/* İlerleme Çubuğu */}

        <div className="relative h-4 bg-gray-100 rounded-full overflow-hidden">

          <div

            className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-out rounded-full ${progressPercentage > 100 ? 'bg-red-500' : progressPercentage < 50 ? 'bg-orange-500' : 'bg-gradient-to-r from-emerald-400 to-teal-500'}`}

            style={{ width: `${Math.min(progressPercentage, 100)}%` }}

          ></div>

        </div>

        <div className="text-center text-sm text-gray-400 mt-2">

          Hedef: {userData.dailyGoalMin && userData.dailyGoalMax ? `${userData.dailyGoalMin}-${userData.dailyGoalMax}` : calorieGoal} kcal

        </div>

      </div>



      {/* Makrolar Kartı */}

      {(() => {

        const proteinGoal = userData.proteinGoal || 150;

        const carbsGoal = userData.carbsGoal || 250;

        const fatGoal = userData.fatGoal || 65;

        const proteinPercentage = proteinGoal > 0 ? (totalProtein / proteinGoal) * 100 : 0;

        const carbsPercentage = carbsGoal > 0 ? (totalCarbs / carbsGoal) * 100 : 0;

        const fatPercentage = fatGoal > 0 ? (totalFat / fatGoal) * 100 : 0;

        const hasWarning = proteinPercentage < 50 || proteinPercentage > 120 || 

                          carbsPercentage < 50 || carbsPercentage > 120 || 

                          fatPercentage < 50 || fatPercentage > 120;

        return (

          <div className={`bg-white rounded-3xl p-6 shadow-sm border ${hasWarning ? 'border-orange-200' : 'border-emerald-50'}`}>

            <h3 className="text-lg font-semibold mb-4 text-gray-700">Makro Besinler</h3>

            <div className="grid grid-cols-3 gap-4">

              <div className="text-center">

                <div className={`text-2xl font-bold ${proteinPercentage > 120 ? 'text-red-600' : proteinPercentage < 50 ? 'text-orange-600' : 'text-blue-600'}`}>

                  {totalProtein.toFixed(1)}g

                </div>

                <div className="text-xs text-gray-500 mt-1">Protein</div>

                <div className="text-xs text-gray-400 mt-0.5">Hedef: {proteinGoal}g</div>

                {/* Protein uyarısı */}

                {totalProtein > 0 && (proteinPercentage < 50 || proteinPercentage > 120) && (

                  <div className={`mt-2 text-xs flex items-center justify-center gap-1 ${proteinPercentage > 120 ? 'text-red-600' : 'text-orange-600'}`}>

                    <AlertCircle size={12} />

                    <span>{proteinPercentage > 120 ? 'Yüksek' : 'Düşük'}</span>

                  </div>

                )}

              </div>

              <div className="text-center">

                <div className={`text-2xl font-bold ${carbsPercentage > 120 ? 'text-red-600' : carbsPercentage < 50 ? 'text-orange-600' : 'text-orange-600'}`}>

                  {totalCarbs.toFixed(1)}g

                </div>

                <div className="text-xs text-gray-500 mt-1">Karbonhidrat</div>

                <div className="text-xs text-gray-400 mt-0.5">Hedef: {carbsGoal}g</div>

                {/* Karbonhidrat uyarısı */}

                {totalCarbs > 0 && (carbsPercentage < 50 || carbsPercentage > 120) && (

                  <div className={`mt-2 text-xs flex items-center justify-center gap-1 ${carbsPercentage > 120 ? 'text-red-600' : 'text-orange-600'}`}>

                    <AlertCircle size={12} />

                    <span>{carbsPercentage > 120 ? 'Yüksek' : 'Düşük'}</span>

                  </div>

                )}

              </div>

              <div className="text-center">

                <div className={`text-2xl font-bold ${fatPercentage > 120 ? 'text-red-600' : fatPercentage < 50 ? 'text-orange-600' : 'text-yellow-600'}`}>

                  {totalFat.toFixed(1)}g

                </div>

                <div className="text-xs text-gray-500 mt-1">Yağ</div>

                <div className="text-xs text-gray-400 mt-0.5">Hedef: {fatGoal}g</div>

                {/* Yağ uyarısı */}

                {totalFat > 0 && (fatPercentage < 50 || fatPercentage > 120) && (

                  <div className={`mt-2 text-xs flex items-center justify-center gap-1 ${fatPercentage > 120 ? 'text-red-600' : 'text-orange-600'}`}>

                    <AlertCircle size={12} />

                    <span>{fatPercentage > 120 ? 'Yüksek' : 'Düşük'}</span>

                  </div>

                )}

              </div>

            </div>

            {/* Genel Makro Uyarısı */}

            {(proteinPercentage < 50 || proteinPercentage > 120 || carbsPercentage < 50 || carbsPercentage > 120 || fatPercentage < 50 || fatPercentage > 120) && (

              <div className={`mt-4 p-3 rounded-xl text-sm flex items-start gap-2 border ${hasWarning ? 'bg-orange-50 text-orange-700 border-orange-200' : ''}`}>

                <AlertCircle size={18} className="shrink-0 mt-0.5" />

                <div className="flex-1">

                  <p className="font-semibold">Makro besin hedeflerinizden sapma var!</p>

                  <div className="text-xs mt-1 space-y-1">

                    {proteinPercentage < 50 && <p>• Protein hedefinizin %{proteinPercentage.toFixed(0)}'sini aldınız. Daha fazla protein tüketin.</p>}

                    {proteinPercentage > 120 && <p>• Protein hedefinizi %{proteinPercentage.toFixed(0)} aştınız.</p>}

                    {carbsPercentage < 50 && <p>• Karbonhidrat hedefinizin %{carbsPercentage.toFixed(0)}'sini aldınız. Daha fazla karbonhidrat tüketin.</p>}

                    {carbsPercentage > 120 && <p>• Karbonhidrat hedefinizi %{carbsPercentage.toFixed(0)} aştınız.</p>}

                    {fatPercentage < 50 && <p>• Yağ hedefinizin %{fatPercentage.toFixed(0)}'sini aldınız. Daha fazla yağ tüketin.</p>}

                    {fatPercentage > 120 && <p>• Yağ hedefinizi %{fatPercentage.toFixed(0)} aştınız.</p>}

                  </div>

                </div>

              </div>

            )}

          </div>

        );

      })()}



      {/* Su Takibi Kartı */}

      <div className={`bg-white rounded-3xl p-6 shadow-sm border ${waterProgress < 50 ? 'border-orange-200' : waterProgress >= 100 ? 'border-blue-200' : 'border-emerald-50'}`}>

        <div className="flex justify-between items-center mb-4">

          <div className="flex items-center gap-2">

            <Droplet className="text-blue-500" size={20} />

            <h3 className="text-lg font-semibold text-gray-700">Su Takibi</h3>

          </div>

          <div className="text-right">

            <div className={`text-xl font-bold ${waterProgress < 50 ? 'text-orange-600' : waterProgress >= 100 ? 'text-blue-600' : 'text-blue-600'}`}>

              {(userData.waterIntake || 0).toFixed(1)}L

            </div>

            <div className="text-xs text-gray-500">/ {waterGoal}L</div>

          </div>

        </div>



        {/* Su uyarısı */}

        {waterProgress < 50 && (userData.waterIntake || 0) > 0 && (

          <div className="mb-4 bg-orange-50 text-orange-700 p-3 rounded-xl text-sm flex items-start gap-2 border border-orange-200">

            <AlertCircle size={18} className="shrink-0 mt-0.5" />

            <div>

              <p className="font-semibold">Su alımınız düşük!</p>

              <p className="text-xs mt-1">Hedefinizin %{waterProgress.toFixed(0)}'sini tamamladınız. Daha fazla su içmeyi unutmayın.</p>

            </div>

          </div>

        )}

        {waterProgress >= 100 && (

          <div className="mb-4 bg-blue-50 text-blue-700 p-3 rounded-xl text-sm flex items-start gap-2 border border-blue-200">

            <div className="shrink-0 mt-0.5">✅</div>

            <div>

              <p className="font-semibold">Harika! Su hedefinizi tamamladınız.</p>

            </div>

          </div>

        )}



        <div className="relative h-4 bg-gray-100 rounded-full overflow-hidden mb-4">

          <div

            className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-out rounded-full ${waterProgress < 50 ? 'bg-orange-400' : waterProgress >= 100 ? 'bg-blue-500' : 'bg-gradient-to-r from-blue-400 to-blue-500'}`}

            style={{ width: `${Math.min(waterProgress, 100)}%` }}

          ></div>

        </div>



        <div className="flex gap-2">

          <button onClick={() => addWater(0.25)} className="flex-1 bg-blue-100 text-blue-700 p-2 rounded-xl font-semibold hover:bg-blue-200 transition">

            +0.25L

          </button>

          <button onClick={() => addWater(0.5)} className="flex-1 bg-blue-200 text-blue-800 p-2 rounded-xl font-semibold hover:bg-blue-300 transition">

            +0.5L

          </button>

          <button onClick={() => addWater(1)} className="flex-1 bg-blue-300 text-blue-900 p-2 rounded-xl font-semibold hover:bg-blue-400 transition">

            +1L

          </button>

        </div>

      </div>



      {/* Öğün Listesi */}

      <div>

        <h3 className="text-lg font-semibold mb-3 flex items-center gap-2 text-gray-700">

          <Utensils size={20} className="text-emerald-500"/> Bugün Yediklerim

        </h3>

        {meals.length === 0 ? (

          <div className="text-center p-8 bg-white rounded-2xl border-2 border-dashed border-gray-200 text-gray-400">

            <PieChart className="mx-auto mb-2 opacity-50" size={40} />

            <p>Henüz bir öğün eklemedin.</p>

            <p className="text-sm">Alttaki butona basarak başla!</p>

          </div>

        ) : (

          <ul className="space-y-3">

            {meals.map((meal) => (

              <li key={meal.id} className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 group">

                <div className="flex justify-between items-start mb-2">

                  <div className="flex items-center gap-3 flex-1">

                      <div className="bg-emerald-100 p-2 rounded-xl text-emerald-600">

                          {meal.isAI ? <Camera size={20} /> : <Utensils size={20} />}

                      </div>

                      <div className="flex-1">

                          <h4 className="font-semibold text-gray-800">{meal.name}</h4>

                          <p className="text-xs text-gray-400">{meal.createdAt?.toDate().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>

                      </div>

                  </div>

                  <div className="flex items-center gap-2">

                      <span className="font-bold text-emerald-600">{meal.calories} kcal</span>

                      <button onClick={() => deleteMeal(meal.id)} className="text-gray-300 hover:text-red-500 transition-colors p-1">

                          <Trash2 size={18} />

                      </button>

                  </div>

                </div>

                {(meal.protein || meal.carbohydrates || meal.fat) && (

                  <div className="flex gap-4 text-xs text-gray-500 mt-2 pt-2 border-t border-gray-100">

                    {meal.protein && <span className="text-blue-600">P: {parseFloat(meal.protein).toFixed(1)}g</span>}

                    {meal.carbohydrates && <span className="text-orange-600">K: {parseFloat(meal.carbohydrates).toFixed(1)}g</span>}

                    {meal.fat && <span className="text-yellow-600">Y: {parseFloat(meal.fat).toFixed(1)}g</span>}

                  </div>

                )}

              </li>

            ))}

          </ul>

        )}

      </div>

    </div>

  );

}



// --- Öğün Ekleme Bileşeni ---

function AddMealView({ onClose, userId }) {

  const [image, setImage] = useState(null);

  const [previewUrl, setPreviewUrl] = useState(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [analysisError, setAnalysisError] = useState(null);

  const [mealName, setMealName] = useState('');

  const [calories, setCalories] = useState('');

  const [protein, setProtein] = useState('');

  const [carbohydrates, setCarbohydrates] = useState('');

  const [fat, setFat] = useState('');

  const [isAIUsed, setIsAIUsed] = useState(false);

  const fileInputRef = useRef(null);



  // Analiz fonksiyonunu ayırdık ki doğrudan çağrılabilsin

  const performAnalysis = async (fileToAnalyze) => {

      setIsAnalyzing(true);

      setAnalysisError(null);

      try {

          const base64 = await fileToBase64(fileToAnalyze);

          const result = await analyzeImageWithGemini(base64);

          setMealName(result.name);

          setCalories(result.calories.toString());

          setProtein(result.protein?.toString() || '');

          setCarbohydrates(result.carbohydrates?.toString() || '');

          setFat(result.fat?.toString() || '');

          setIsAIUsed(true);

      } catch (error) {

          console.error(error);

          setAnalysisError(error.message || "Analiz başarısız oldu. Lütfen manuel girin.");

      } finally {

          setIsAnalyzing(false);

      }

  };



  const handleImageChange = (e) => {

    const file = e.target.files[0];

    if (file) {

      setImage(file);

      setPreviewUrl(URL.createObjectURL(file));

      setAnalysisError(null);

      // Otomatik analiz başlat

      performAnalysis(file);

    }

  };



  const handleSave = async () => {

    if (!mealName || !calories) {

        alert("Lütfen yemek adı ve kalorisini girin.");

        return;

    }

    try {

        const mealData = {

            name: mealName,

            calories: parseInt(calories),

            createdAt: serverTimestamp(),

            isAI: isAIUsed

        };

        

        if (protein) mealData.protein = parseFloat(protein);

        if (carbohydrates) mealData.carbohydrates = parseFloat(carbohydrates);

        if (fat) mealData.fat = parseFloat(fat);

        

        await addDoc(collection(db, 'artifacts', APP_ID, 'users', userId, 'meals'), mealData);

        onClose();

    } catch (e) {

        console.error("Kayıt hatası", e);

        alert("Kaydedilirken bir hata oluştu: " + e.message);

    }

  };



  return (

    <div className="bg-white rounded-3xl shadow-xl overflow-hidden animate-in zoom-in-95 duration-300">

      <div className="bg-gray-50 p-4 flex items-center gap-2 border-b">

        <button onClick={onClose} className="text-gray-500 hover:bg-gray-200 p-2 rounded-full transition">

            <ChevronLeft />

        </button>

        <h2 className="text-lg font-semibold">Yeni Öğün Ekle</h2>

      </div>



      <div className="p-6 space-y-6">

        {/* Resim Yükleme Alanı */}

        <div className="flex flex-col items-center gap-4">

            <div

              onClick={() => !isAnalyzing && fileInputRef.current?.click()}

              className={`w-full h-48 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden relative ${previewUrl ? 'border-emerald-400' : 'border-gray-300 hover:bg-gray-50'} ${isAnalyzing ? 'cursor-not-allowed opacity-80' : ''}`}

            >

                {previewUrl ? (

                    <img src={previewUrl} alt="Yemek Önizleme" className="w-full h-full object-cover" />

                ) : (

                    <div className="text-gray-400 flex flex-col items-center">

                        <Camera size={48} className="mb-2 text-emerald-500 opacity-50" />

                        <p>Fotoğraf çek veya yükle</p>

                    </div>

                )}

                {isAnalyzing && (

                     <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center text-white backdrop-blur-sm z-10">

                        <Loader2 className="animate-spin mb-2" size={32} />

                        <p className="font-medium">Yapay Zeka İnceliyor...</p>

                     </div>

                )}

            </div>

            <input

                type="file"

                accept="image/*"

                className="hidden"

                ref={fileInputRef}

                onChange={handleImageChange}

                disabled={isAnalyzing}

            />



            {analysisError && (

                <p className="text-red-500 text-sm flex items-center gap-1 bg-red-50 p-2 rounded-lg w-full">

                    <AlertCircle size={16} /> {analysisError}

                </p>

            )}

        </div>



        {/* Manuel Giriş Alanları */}

        <div className="space-y-4">

            <div>

                <label className="block text-sm font-medium text-gray-700 mb-1">Yemek Adı</label>

                <input

                    type="text"

                    value={mealName}

                    onChange={(e) => setMealName(e.target.value)}

                    placeholder="Örn: Mercimek Çorbası"

                    disabled={isAnalyzing}

                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition disabled:bg-gray-100"

                />

            </div>

            <div>

                <label className="block text-sm font-medium text-gray-700 mb-1">Kalori (kcal)</label>

                <input

                    type="number"

                    value={calories}

                    onChange={(e) => setCalories(e.target.value)}

                    placeholder="Örn: 350"

                    disabled={isAnalyzing}

                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition disabled:bg-gray-100"

                />

            </div>

            <div className="grid grid-cols-3 gap-3">

                <div>

                    <label className="block text-sm font-medium text-gray-700 mb-1">Protein (g)</label>

                    <input

                        type="number"

                        step="0.1"

                        value={protein}

                        onChange={(e) => setProtein(e.target.value)}

                        placeholder="0"

                        disabled={isAnalyzing}

                        className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition disabled:bg-gray-100"

                    />

                </div>

                <div>

                    <label className="block text-sm font-medium text-gray-700 mb-1">Karbonhidrat (g)</label>

                    <input

                        type="number"

                        step="0.1"

                        value={carbohydrates}

                        onChange={(e) => setCarbohydrates(e.target.value)}

                        placeholder="0"

                        disabled={isAnalyzing}

                        className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none transition disabled:bg-gray-100"

                    />

                </div>

                <div>

                    <label className="block text-sm font-medium text-gray-700 mb-1">Yağ (g)</label>

                    <input

                        type="number"

                        step="0.1"

                        value={fat}

                        onChange={(e) => setFat(e.target.value)}

                        placeholder="0"

                        disabled={isAnalyzing}

                        className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500 outline-none transition disabled:bg-gray-100"

                    />

                </div>

            </div>

        </div>



        <button

            onClick={handleSave}

            disabled={!mealName || !calories || isAnalyzing}

            className="w-full bg-emerald-600 text-white p-4 rounded-xl font-bold text-lg hover:bg-emerald-700 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"

        >

            <Save size={20} /> Kaydet

        </button>

      </div>

    </div>

  );

}



// --- Ayarlar Bileşeni ---

function SettingsView({ onClose, currentSettings, onSave }) {

    const [userName, setUserName] = useState(currentSettings.userName || '');

    const [useCalorieRange, setUseCalorieRange] = useState(!!(currentSettings.dailyGoalMin && currentSettings.dailyGoalMax));

    const [goal, setGoal] = useState(currentSettings.dailyGoal || 2000);

    const [goalMin, setGoalMin] = useState(currentSettings.dailyGoalMin || 2000);

    const [goalMax, setGoalMax] = useState(currentSettings.dailyGoalMax || 2100);

    const [useWaterRange, setUseWaterRange] = useState(!!(currentSettings.waterGoalMin && currentSettings.waterGoalMax));

    const [waterGoal, setWaterGoal] = useState(currentSettings.waterGoal || 3.5);

    const [waterGoalMin, setWaterGoalMin] = useState(currentSettings.waterGoalMin || 3.5);

    const [waterGoalMax, setWaterGoalMax] = useState(currentSettings.waterGoalMax || 5);

    const [proteinGoal, setProteinGoal] = useState(currentSettings.proteinGoal || 150);

    const [carbsGoal, setCarbsGoal] = useState(currentSettings.carbsGoal || 250);

    const [fatGoal, setFatGoal] = useState(currentSettings.fatGoal || 65);



    const handleSave = async () => {

        try {

            console.log("Ayarlar kaydediliyor...");

            const settings = {

                userName: userName,

            };

            

            if (useCalorieRange) {

                settings.dailyGoalMin = parseFloat(goalMin) || 2000;

                settings.dailyGoalMax = parseFloat(goalMax) || 2100;

                settings.dailyGoal = (settings.dailyGoalMin + settings.dailyGoalMax) / 2;

            } else {

                settings.dailyGoal = parseInt(goal) || 2000;

                settings.dailyGoalMin = null;

                settings.dailyGoalMax = null;

            }

            

            if (useWaterRange) {

                settings.waterGoalMin = parseFloat(waterGoalMin) || 3.5;

                settings.waterGoalMax = parseFloat(waterGoalMax) || 5;

                settings.waterGoal = (settings.waterGoalMin + settings.waterGoalMax) / 2;

            } else {

                settings.waterGoal = parseFloat(waterGoal) || 3.5;

                settings.waterGoalMin = null;

                settings.waterGoalMax = null;

            }

            

            // Makro hedefleri

            settings.proteinGoal = parseFloat(proteinGoal) || 150;

            settings.carbsGoal = parseFloat(carbsGoal) || 250;

            settings.fatGoal = parseFloat(fatGoal) || 65;

            

            console.log("Kaydedilecek ayarlar:", settings);

            await onSave(settings);

            console.log("Ayarlar başarıyla kaydedildi");

        } catch (error) {

            console.error("Ayarlar kaydetme hatası (SettingsView):", error);

            alert("Ayarlar kaydedilirken bir hata oluştu: " + error.message);

        }

    };



    return (

        <div className="bg-white rounded-3xl shadow-xl overflow-hidden animate-in slide-in-from-right duration-300">

             <div className="bg-gray-50 p-4 flex items-center gap-2 border-b">

                <button onClick={onClose} className="text-gray-500 hover:bg-gray-200 p-2 rounded-full transition">

                    <ChevronLeft />

                </button>

                <h2 className="text-lg font-semibold">Ayarlar</h2>

            </div>

            <div className="p-6 space-y-6">

                <div>

                    <label className="block text-sm font-medium text-gray-700 mb-1">

                        Kullanıcı İsmi

                    </label>

                    <input

                        type="text"

                        value={userName}

                        onChange={(e) => setUserName(e.target.value)}

                        placeholder="İsminizi girin"

                        className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"

                    />

                </div>



                <div className="pt-4 border-t">

                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-3">

                        <Target size={18} className="text-emerald-500"/> Günlük Kalori Hedefi

                    </label>

                    

                    <div className="flex items-center gap-2 mb-3">

                        <input

                            type="checkbox"

                            checked={useCalorieRange}

                            onChange={(e) => setUseCalorieRange(e.target.checked)}

                            className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"

                        />

                        <label className="text-sm text-gray-600">Aralık kullan (örn: 2000-2100)</label>

                    </div>

                    

                    {useCalorieRange ? (

                        <div className="grid grid-cols-2 gap-3">

                            <div>

                                <label className="block text-xs text-gray-500 mb-1">Minimum</label>

                                <input

                                    type="number"

                                    value={goalMin}

                                    onChange={(e) => setGoalMin(e.target.value)}

                                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"

                                />

                            </div>

                            <div>

                                <label className="block text-xs text-gray-500 mb-1">Maksimum</label>

                                <input

                                    type="number"

                                    value={goalMax}

                                    onChange={(e) => setGoalMax(e.target.value)}

                                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"

                                />

                            </div>

                        </div>

                    ) : (

                        <input

                            type="number"

                            value={goal}

                            onChange={(e) => setGoal(e.target.value)}

                            className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"

                        />

                    )}

                </div>



                <div className="pt-4 border-t">

                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-3">

                        <Droplet size={18} className="text-blue-500"/> Günlük Su Hedefi (Litre)

                    </label>

                    

                    <div className="flex items-center gap-2 mb-3">

                        <input

                            type="checkbox"

                            checked={useWaterRange}

                            onChange={(e) => setUseWaterRange(e.target.checked)}

                            className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"

                        />

                        <label className="text-sm text-gray-600">Aralık kullan (örn: 3.5L-5L)</label>

                    </div>

                    

                    {useWaterRange ? (

                        <div className="grid grid-cols-2 gap-3">

                            <div>

                                <label className="block text-xs text-gray-500 mb-1">Minimum (L)</label>

                                <input

                                    type="number"

                                    step="0.1"

                                    value={waterGoalMin}

                                    onChange={(e) => setWaterGoalMin(e.target.value)}

                                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"

                                />

                            </div>

                            <div>

                                <label className="block text-xs text-gray-500 mb-1">Maksimum (L)</label>

                                <input

                                    type="number"

                                    step="0.1"

                                    value={waterGoalMax}

                                    onChange={(e) => setWaterGoalMax(e.target.value)}

                                    className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"

                                />

                            </div>

                        </div>

                    ) : (

                        <input

                            type="number"

                            step="0.1"

                            value={waterGoal}

                            onChange={(e) => setWaterGoal(e.target.value)}

                            className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"

                        />

                    )}

                </div>



                {/* Makro Besin Hedefleri */}

                <div className="space-y-3">

                    <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">

                        <PieChart size={16} /> Makro Besin Hedefleri

                    </h3>

                    <div className="grid grid-cols-3 gap-3">

                        <div>

                            <label className="block text-xs text-gray-500 mb-1">Protein (g)</label>

                            <input

                                type="number"

                                value={proteinGoal}

                                onChange={(e) => setProteinGoal(e.target.value)}

                                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"

                            />

                        </div>

                        <div>

                            <label className="block text-xs text-gray-500 mb-1">Karbonhidrat (g)</label>

                            <input

                                type="number"

                                value={carbsGoal}

                                onChange={(e) => setCarbsGoal(e.target.value)}

                                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none"

                            />

                        </div>

                        <div>

                            <label className="block text-xs text-gray-500 mb-1">Yağ (g)</label>

                            <input

                                type="number"

                                value={fatGoal}

                                onChange={(e) => setFatGoal(e.target.value)}

                                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-yellow-500 outline-none"

                            />

                        </div>

                    </div>

                </div>



                <button

                    onClick={handleSave}

                    className="w-full bg-gray-900 text-white p-4 rounded-xl font-bold hover:bg-black transition mt-4"

                >

                    Ayarları Kaydet

                </button>

            </div>

        </div>

    )

}



// --- Raporlar Bileşeni ---

function ReportsView({ onClose, allMeals, userId }) {

  const [filterType, setFilterType] = useState('daily'); // daily, weekly, monthly, custom

  const [customStartDate, setCustomStartDate] = useState('');

  const [customEndDate, setCustomEndDate] = useState('');

  const [waterRecords, setWaterRecords] = useState({}); // {dateString: amount}

  // Su kayıtlarını çek

  useEffect(() => {

    if (!userId) return;

    const waterRecordsRef = collection(db, 'artifacts', APP_ID, 'users', userId, 'waterRecords');

    const unsubscribeWater = onSnapshot(waterRecordsRef, (snapshot) => {

      const records = {};

      snapshot.docs.forEach(doc => {

        const data = doc.data();

        if (data.date) {

          const dateStr = data.date.toDate ? data.date.toDate().toDateString() : new Date(data.date).toDateString();

          records[dateStr] = data.amount || 0;

        }

      });

      setWaterRecords(records);

    }, (error) => {

      console.error("Su kayıtları çekme hatası:", error);

    });

    return () => unsubscribeWater();

  }, [userId]);

  // Filtreleme fonksiyonu

  const getFilteredMeals = useMemo(() => {

    const now = new Date();

    let startDate;

    switch (filterType) {

      case 'weekly':

        startDate = new Date(now);

        startDate.setDate(now.getDate() - 7);

        break;

      case 'monthly':

        startDate = new Date(now);

        startDate.setMonth(now.getMonth() - 1);

        break;

      case 'custom':

        if (customStartDate && customEndDate) {

          startDate = new Date(customStartDate);

          const endDate = new Date(customEndDate);

          endDate.setHours(23, 59, 59, 999);

          return allMeals.filter(meal => {

            if (!meal.createdAt?.toDate) return false;

            const mealDate = meal.createdAt.toDate();

            return mealDate >= startDate && mealDate <= endDate;

          });

        }

        return allMeals;

      default: // daily

        return allMeals;

    }

    return allMeals.filter(meal => {

      if (!meal.createdAt?.toDate) return false;

      const mealDate = meal.createdAt.toDate();

      return mealDate >= startDate && mealDate <= now;

    });

  }, [allMeals, filterType, customStartDate, customEndDate]);

  // Öğünleri günlere göre grupla

  const mealsByDate = useMemo(() => {

    const grouped = {};

    getFilteredMeals.forEach(meal => {

      if (meal.createdAt?.toDate) {

        const date = meal.createdAt.toDate().toDateString();

        if (!grouped[date]) {

          grouped[date] = [];

        }

        grouped[date].push(meal);

      }

    });

    return grouped;

  }, [getFilteredMeals]);



  // Tarihleri sırala (en yeni önce)

  const sortedDates = useMemo(() => {

    return Object.keys(mealsByDate).sort((a, b) => new Date(b) - new Date(a));

  }, [mealsByDate]);



  // Günlük toplamları hesapla

  const getDailyTotals = (meals, dateString) => {

    const totals = {

      calories: meals.reduce((acc, meal) => acc + (parseInt(meal.calories) || 0), 0),

      protein: meals.reduce((acc, meal) => acc + (parseFloat(meal.protein) || 0), 0),

      carbohydrates: meals.reduce((acc, meal) => acc + (parseFloat(meal.carbohydrates) || 0), 0),

      fat: meals.reduce((acc, meal) => acc + (parseFloat(meal.fat) || 0), 0),

      water: waterRecords[dateString] || 0

    };

    return totals;

  };



  const formatDate = (dateString) => {

    const date = new Date(dateString);

    const today = new Date();

    const yesterday = new Date(today);

    yesterday.setDate(yesterday.getDate() - 1);

    

    if (date.toDateString() === today.toDateString()) {

      return 'Bugün';

    } else if (date.toDateString() === yesterday.toDateString()) {

      return 'Dün';

    } else {

      return date.toLocaleDateString('tr-TR', { 

        weekday: 'long', 

        year: 'numeric', 

        month: 'long', 

        day: 'numeric' 

      });

    }

  };



  return (

    <div className="bg-white rounded-3xl shadow-xl overflow-hidden animate-in slide-in-from-right duration-300">

      <div className="bg-gray-50 p-4 flex items-center gap-2 border-b">

        <button onClick={onClose} className="text-gray-500 hover:bg-gray-200 p-2 rounded-full transition">

          <ChevronLeft />

        </button>

        <h2 className="text-lg font-semibold flex items-center gap-2">

          <FileText size={20} /> Raporlar

        </h2>

      </div>



      {/* Filtreleme Butonları */}

      <div className="p-4 border-b bg-white space-y-3">

        <div className="flex gap-2">

          <button

            onClick={() => setFilterType('daily')}

            className={`flex-1 p-2 rounded-xl font-medium text-sm transition ${

              filterType === 'daily' 

                ? 'bg-emerald-500 text-white' 

                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'

            }`}

          >

            Günlük

          </button>

          <button

            onClick={() => setFilterType('weekly')}

            className={`flex-1 p-2 rounded-xl font-medium text-sm transition ${

              filterType === 'weekly' 

                ? 'bg-emerald-500 text-white' 

                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'

            }`}

          >

            Haftalık

          </button>

          <button

            onClick={() => setFilterType('monthly')}

            className={`flex-1 p-2 rounded-xl font-medium text-sm transition ${

              filterType === 'monthly' 

                ? 'bg-emerald-500 text-white' 

                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'

            }`}

          >

            Aylık

          </button>

          <button

            onClick={() => setFilterType('custom')}

            className={`flex-1 p-2 rounded-xl font-medium text-sm transition flex items-center justify-center gap-1 ${

              filterType === 'custom' 

                ? 'bg-emerald-500 text-white' 

                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'

            }`}

          >

            <Calendar size={16} /> Özel

          </button>

        </div>



        {/* Özel Tarih Seçimi */}

        {filterType === 'custom' && (

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-200">

            <div>

              <label className="block text-xs text-gray-500 mb-1">Başlangıç Tarihi</label>

              <input

                type="date"

                value={customStartDate}

                onChange={(e) => setCustomStartDate(e.target.value)}

                className="w-full p-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"

              />

            </div>

            <div>

              <label className="block text-xs text-gray-500 mb-1">Bitiş Tarihi</label>

              <input

                type="date"

                value={customEndDate}

                onChange={(e) => setCustomEndDate(e.target.value)}

                className="w-full p-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"

              />

            </div>

          </div>

        )}

      </div>



      {/* Haftalık/Aylık/Özel Özet (Eğer filtre aktifse) */}

      {(filterType === 'weekly' || filterType === 'monthly' || filterType === 'custom') && (

        <div className="p-4 bg-gradient-to-r from-emerald-50 to-teal-50 border-b">

          {(() => {

            const allFilteredMeals = getFilteredMeals;

            // Su toplamını hesapla

            const filteredDates = Object.keys(mealsByDate);

            const totalWater = filteredDates.reduce((acc, dateStr) => {

              return acc + (waterRecords[dateStr] || 0);

            }, 0);

            const avgWater = filteredDates.length > 0 ? (totalWater / filteredDates.length).toFixed(1) : 0;

            const totals = {

              calories: allFilteredMeals.reduce((acc, meal) => acc + (parseInt(meal.calories) || 0), 0),

              protein: allFilteredMeals.reduce((acc, meal) => acc + (parseFloat(meal.protein) || 0), 0),

              carbohydrates: allFilteredMeals.reduce((acc, meal) => acc + (parseFloat(meal.carbohydrates) || 0), 0),

              fat: allFilteredMeals.reduce((acc, meal) => acc + (parseFloat(meal.fat) || 0), 0),

              water: totalWater

            };

            const dayCount = Object.keys(mealsByDate).length;

            const avgCalories = dayCount > 0 ? Math.round(totals.calories / dayCount) : 0;

            return (

              <div className="bg-white rounded-2xl p-4 shadow-sm">

                <h3 className="font-semibold text-gray-800 mb-3">

                  {filterType === 'weekly' ? '7 Günlük Özet' : filterType === 'monthly' ? '30 Günlük Özet' : 'Özel Tarih Aralığı Özeti'}

                </h3>

                <div className="grid grid-cols-2 gap-4">

                  <div>

                    <div className="text-2xl font-bold text-emerald-600">{totals.calories}</div>

                    <div className="text-xs text-gray-500">Toplam Kalori</div>

                    <div className="text-xs text-gray-400 mt-1">Günlük Ort: {avgCalories} kcal</div>

                  </div>

                  <div>

                    <div className="text-2xl font-bold text-blue-600">{dayCount}</div>

                    <div className="text-xs text-gray-500">Kayıtlı Gün</div>

                  </div>

                </div>

                <div className="mt-3 pt-3 border-t border-gray-100">

                  <div className="flex gap-4 text-xs mb-2">

                    <div className="text-blue-600">P: {totals.protein.toFixed(1)}g</div>

                    <div className="text-orange-600">K: {totals.carbohydrates.toFixed(1)}g</div>

                    <div className="text-yellow-600">Y: {totals.fat.toFixed(1)}g</div>

                  </div>

                  <div className="flex items-center gap-2 text-xs text-blue-600 mt-2 pt-2 border-t border-gray-100">

                    <Droplet size={14} />

                    <span>Toplam Su: {totals.water.toFixed(1)}L</span>

                    {dayCount > 0 && <span className="text-gray-400">(Günlük Ort: {avgWater}L)</span>}

                  </div>

                </div>

              </div>

            );

          })()}

        </div>

      )}



      <div className="p-6 space-y-6 max-h-[calc(100vh-300px)] overflow-y-auto">

        {sortedDates.length === 0 ? (

          <div className="text-center p-8 text-gray-400">

            <Calendar className="mx-auto mb-2 opacity-50" size={40} />

            <p>Henüz öğün kaydı yok.</p>

          </div>

        ) : (

          sortedDates.map(dateString => {

            const meals = mealsByDate[dateString];

            const totals = getDailyTotals(meals, dateString);



            return (

              <div key={dateString} className="bg-gray-50 rounded-2xl p-4 border border-gray-200">

                <div className="flex justify-between items-center mb-4">

                  <h3 className="font-semibold text-gray-800 capitalize">{formatDate(dateString)}</h3>

                  <div className="text-right">

                    <div className="text-xl font-bold text-emerald-600">{totals.calories} kcal</div>

                    <div className="text-xs text-gray-500 flex gap-2 mt-1">

                      <span className="text-blue-600">P: {totals.protein.toFixed(1)}g</span>

                      <span className="text-orange-600">K: {totals.carbohydrates.toFixed(1)}g</span>

                      <span className="text-yellow-600">Y: {totals.fat.toFixed(1)}g</span>

                    </div>

                    {totals.water > 0 && (

                      <div className="text-xs text-blue-600 flex items-center gap-1 mt-1 justify-end">

                        <Droplet size={12} />

                        <span>Su: {totals.water.toFixed(1)}L</span>

                      </div>

                    )}

                  </div>

                </div>



                <div className="space-y-2">

                  {meals.map(meal => (

                    <div key={meal.id} className="bg-white p-3 rounded-xl flex justify-between items-center">

                      <div className="flex items-center gap-2 flex-1">

                        <div className="bg-emerald-100 p-1.5 rounded-lg text-emerald-600">

                          {meal.isAI ? <Camera size={16} /> : <Utensils size={16} />}

                        </div>

                        <div className="flex-1">

                          <div className="font-medium text-gray-800 text-sm">{meal.name}</div>

                          <div className="text-xs text-gray-400">

                            {meal.createdAt?.toDate().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}

                            {(meal.protein || meal.carbohydrates || meal.fat) && (

                              <span className="ml-2">

                                {meal.protein && <span className="text-blue-600">P:{parseFloat(meal.protein).toFixed(1)}g </span>}

                                {meal.carbohydrates && <span className="text-orange-600">K:{parseFloat(meal.carbohydrates).toFixed(1)}g </span>}

                                {meal.fat && <span className="text-yellow-600">Y:{parseFloat(meal.fat).toFixed(1)}g</span>}

                              </span>

                            )}

                          </div>

                        </div>

                      </div>

                      <div className="font-semibold text-emerald-600 text-sm">{meal.calories} kcal</div>

                    </div>

                  ))}

                </div>

              </div>

            );

          })

        )}

      </div>

    </div>

  );

}



// --- Login Bileşeni ---

function LoginView() {

  const [isLogin, setIsLogin] = useState(true); // true: login, false: register

  const [email, setEmail] = useState('');

  const [password, setPassword] = useState('');

  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState('');

  const [loading, setLoading] = useState(false);



  const handleSubmit = async (e) => {

    e.preventDefault();

    setError('');

    setLoading(true);



    try {

      if (isLogin) {

        // Giriş yap

        await signInWithEmailAndPassword(auth, email, password);

      } else {

        // Kayıt ol

        if (password !== confirmPassword) {

          setError('Şifreler eşleşmiyor');

          setLoading(false);

          return;

        }

        if (password.length < 6) {

          setError('Şifre en az 6 karakter olmalıdır');

          setLoading(false);

          return;

        }

        await createUserWithEmailAndPassword(auth, email, password);

      }

    } catch (error) {

      console.error("Auth hatası:", error);

      let errorMessage = "Bir hata oluştu";

      

      switch (error.code) {

        case 'auth/user-not-found':

          errorMessage = 'Bu email ile kayıtlı kullanıcı bulunamadı';

          break;

        case 'auth/wrong-password':

          errorMessage = 'Şifre yanlış';

          break;

        case 'auth/email-already-in-use':

          errorMessage = 'Bu email zaten kullanılıyor';

          break;

        case 'auth/weak-password':

          errorMessage = 'Şifre çok zayıf. En az 6 karakter olmalıdır';

          break;

        case 'auth/invalid-email':

          errorMessage = 'Geçersiz email adresi';

          break;

        default:

          errorMessage = error.message || 'Bir hata oluştu';

      }

      

      setError(errorMessage);

    } finally {

      setLoading(false);

    }

  };



  return (

    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-blue-50 flex items-center justify-center p-4">

      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 animate-in zoom-in-95 duration-300">

        {/* Logo ve Başlık */}

        <div className="text-center mb-8">

          <div className="flex justify-center mb-4">

            <div className="bg-gradient-to-r from-emerald-500 to-teal-600 p-4 rounded-full">

              <Flame className="text-white" fill="currentColor" size={40} />

            </div>

          </div>

          <h1 className="text-3xl font-bold bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent mb-2">

            Kalori Takipçim

          </h1>

          <p className="text-gray-500 text-sm">

            {isLogin ? 'Hesabınıza giriş yapın' : 'Yeni hesap oluşturun'}

          </p>

        </div>



        {/* Form */}

        <form onSubmit={handleSubmit} className="space-y-4">

          {/* Email */}

          <div>

            <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-2">

              <Mail size={16} className="text-emerald-500" />

              Email

            </label>

            <input

              type="email"

              value={email}

              onChange={(e) => setEmail(e.target.value)}

              placeholder="ornek@email.com"

              required

              disabled={loading}

              className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition disabled:bg-gray-100"

            />

          </div>



          {/* Şifre */}

          <div>

            <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-2">

              <Lock size={16} className="text-emerald-500" />

              Şifre

            </label>

            <input

              type="password"

              value={password}

              onChange={(e) => setPassword(e.target.value)}

              placeholder="••••••••"

              required

              disabled={loading}

              className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition disabled:bg-gray-100"

            />

          </div>



          {/* Şifre Tekrar (Sadece kayıt için) */}

          {!isLogin && (

            <div>

              <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-2">

                <Lock size={16} className="text-emerald-500" />

                Şifre Tekrar

              </label>

              <input

                type="password"

                value={confirmPassword}

                onChange={(e) => setConfirmPassword(e.target.value)}

                placeholder="••••••••"

                required

                disabled={loading}

                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition disabled:bg-gray-100"

              />

            </div>

          )}



          {/* Hata Mesajı */}

          {error && (

            <div className="bg-red-50 text-red-700 p-3 rounded-xl text-sm flex items-start gap-2">

              <AlertCircle size={18} className="shrink-0 mt-0.5" />

              <span>{error}</span>

            </div>

          )}



          {/* Submit Butonu */}

          <button

            type="submit"

            disabled={loading}

            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white p-4 rounded-xl font-bold text-lg hover:from-emerald-600 hover:to-teal-700 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-lg"

          >

            {loading ? (

              <>

                <Loader2 className="animate-spin" size={20} />

                {isLogin ? 'Giriş yapılıyor...' : 'Kayıt olunuyor...'}

              </>

            ) : (

              <>

                {isLogin ? 'Giriş Yap' : 'Kayıt Ol'}

              </>

            )}

          </button>

        </form>



        {/* Login/Register Toggle */}

        <div className="mt-6 text-center">

          <button

            onClick={() => {

              setIsLogin(!isLogin);

              setError('');

              setPassword('');

              setConfirmPassword('');

            }}

            disabled={loading}

            className="text-emerald-600 hover:text-emerald-700 font-medium text-sm transition flex items-center gap-2 mx-auto"

          >

            {isLogin ? (

              <>

                <UserPlus size={16} />

                Hesabınız yok mu? Kayıt olun

              </>

            ) : (

              <>

                Zaten hesabınız var mı? Giriş yapın

              </>

            )}

          </button>

        </div>

      </div>

    </div>

  );

}

