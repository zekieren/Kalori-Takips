# Firebase Kurulum Talimatları

Uygulamanın çalışması için Firebase Console'da şu ayarları yapmanız gerekiyor:

## 1. Authentication (Kimlik Doğrulama) Ayarları

1. Firebase Console'a gidin: https://console.firebase.google.com/
2. Projenizi seçin: `kaloria-ai-c9663`
3. Sol menüden **Authentication** seçin
4. **Sign-in method** sekmesine gidin
5. **Anonymous** (Anonim) seçeneğini bulun ve **Enable** (Etkinleştir) yapın
6. **Save** (Kaydet) butonuna tıklayın

## 2. Firestore Database Rules (Veritabanı Kuralları)

1. Firebase Console'da sol menüden **Firestore Database** seçin
2. **Rules** sekmesine gidin
3. Aşağıdaki kuralları yapıştırın:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Artifacts koleksiyonu altındaki kullanıcı verileri
    match /artifacts/{appId}/users/{userId} {
      // Kullanıcı sadece kendi verilerini okuyup yazabilir
      allow read, write: if request.auth != null && request.auth.uid == userId;
      
      // Kullanıcının öğünleri
      match /meals/{mealId} {
        // Kullanıcı sadece kendi öğünlerini okuyup yazabilir
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }
  }
}
```

4. **Publish** (Yayınla) butonuna tıklayın

## 3. Firestore Database Oluşturma

Eğer henüz Firestore Database oluşturmadıysanız:

1. **Firestore Database** sayfasına gidin
2. **Create database** (Veritabanı oluştur) butonuna tıklayın
3. **Start in test mode** (Test modunda başlat) seçeneğini seçin (sonra yukarıdaki rules'u uygulayın)
4. Lokasyon seçin (örn: `europe-west1`)
5. **Enable** (Etkinleştir) butonuna tıklayın

## Notlar

- Anonim authentication mutlaka etkinleştirilmelidir
- Firestore rules yukarıdaki gibi ayarlanmalıdır
- Kurallar yayınlandıktan sonra birkaç saniye içinde aktif olur

