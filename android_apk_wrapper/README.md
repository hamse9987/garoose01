# Garoose Exchange — Android APK Wrapper (Automatic SMS Reader)

This folder builds a real Android `.apk` that wraps the Garoose Exchange web app and automatically listens for incoming **eDahab Dollar** and **ZAAD Dollar** SMS notifications in the background and foreground.

## Sida looga soo dejiyo `.apk` GitHub Actions
1. Ku xidh mashruucan **GitHub** (riix badhanka **GitHub** ee chat-ka).
2. Fur repository-gaaga GitHub → tab-ka **Actions**.
3. Dooro **Build Android APK** → riix **Run workflow**.
4. Markuu dhammeeyo (2–3 daqiiqo), hoos ka soo deji **Artifacts → `Garoose-Exchange-APK`**, kadibna ku rakib `app-debug.apk` mobaylkaaga Android-ka.

## Habaynta SMS-ka Automatic-ga ah (1 mar oo keliya)
1. Fur app-ka web-ka ama APK-ga adigoo ku galaya **Admin**.
2. Tag **Admin & Keys → Automatic Android APK SMS Receiver (Webhook)** → abuur **Webhook Key** (`grx_wh_...`).
3. Gudaha APK-ga mobaylka, riix badhanka sare ee **SMS Setup**.
4. Geli **Webhook Key**-gaaga, hubi in **App HTTPS URL** uu sax yahay, kadibna riix **Save & Reload**.
5. U oggolow rukhsadda **SMS** marka Android ku weydiiyo.

## Sida uu u shaqeeyo
- Wuxuu si toos ah u akhrinayaa kaliya SMS-ka **eDahab / Somtel** iyo **ZAAD / Telesom** (ma akhrinayo fariimaha gaarka ah).
- Wuxuu fariinta ku soo dirayaa `POST /api/sms/webhook` isagoo isticmaalaya `X-Webhook-Key`.
- Badhamada **`*770*...#`** (eDahab) iyo **`*220*...#`** (ZAAD) waxay furayaan dialer-ka telefoonka (`Intent.ACTION_DIAL`) adigoon lacagtu si toos ah u bixin.
