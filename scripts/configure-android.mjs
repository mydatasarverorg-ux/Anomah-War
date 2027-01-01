import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.log('AndroidManifest.xml not found, skipping patch.');
  process.exit(0);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

// Ensure landscape orientation and hardware-accelerated WebGL on MainActivity
if (!manifest.includes('android:screenOrientation')) {
  manifest = manifest.replace(
    /<activity\b/,
    '<activity\n            android:screenOrientation="sensorLandscape"',
  );
}

if (!manifest.includes('android:hardwareAccelerated')) {
  manifest = manifest.replace(
    /<application\b/,
    '<application\n        android:hardwareAccelerated="true"',
  );
}

if (!manifest.includes('android:usesCleartextTraffic')) {
  manifest = manifest.replace(
    /<application\b/,
    '<application\n        android:usesCleartextTraffic="true"',
  );
}

const neededPermissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_WIFI_STATE',
  'android.permission.BLUETOOTH',
  'android.permission.BLUETOOTH_ADMIN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.NEARBY_WIFI_DEVICES',
  'android.permission.WAKE_LOCK',
];

for (const perm of neededPermissions) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`,
    );
  }
}

fs.writeFileSync(manifestPath, manifest, 'utf8');

// Patch Android styles.xml for fullscreen (hides system status/battery/clock bar by default)
const stylesPath = path.resolve('android/app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      '</style>',
      '        <item name="android:windowFullscreen">true</item>\n' +
        '        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n' +
        '    </style>',
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
  }
}

// Patch MainActivity.java to enable Sticky Immersive Mode (bars hide automatically; swipe reveals them briefly!)
const mainActDir = path.resolve('android/app/src/main/java');
if (fs.existsSync(mainActDir)) {
  const findMainActivity = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const hit = findMainActivity(full);
        if (hit) return hit;
      } else if (entry.name === 'MainActivity.java') {
        return full;
      }
    }
    return null;
  };
  const mainActPath = findMainActivity(mainActDir);
  if (mainActPath) {
    let java = fs.readFileSync(mainActPath, 'utf8');
    if (!java.includes('BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE')) {
      java = java.replace(
        'import com.getcapacitor.BridgeActivity;',
        'import android.os.Bundle;\n' +
          'import android.view.View;\n' +
          'import android.view.WindowManager;\n' +
          'import androidx.core.view.WindowCompat;\n' +
          'import androidx.core.view.WindowInsetsCompat;\n' +
          'import androidx.core.view.WindowInsetsControllerCompat;\n' +
          'import com.getcapacitor.BridgeActivity;',
      );
      java = java.replace(
        /public class MainActivity extends BridgeActivity\s*\{/,
        'public class MainActivity extends BridgeActivity {\n' +
          '    private void hideSystemBars() {\n' +
          '        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);\n' +
          '        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());\n' +
          '        if (controller != null) {\n' +
          '            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);\n' +
          '            controller.hide(WindowInsetsCompat.Type.systemBars());\n' +
          '        }\n' +
          '        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);\n' +
          '    }\n' +
          '    @Override\n' +
          '    protected void onCreate(Bundle savedInstanceState) {\n' +
          '        super.onCreate(savedInstanceState);\n' +
          '        hideSystemBars();\n' +
          '    }\n' +
          '    @Override\n' +
          '    public void onWindowFocusChanged(boolean hasFocus) {\n' +
          '        super.onWindowFocusChanged(hasFocus);\n' +
          '        if (hasFocus) hideSystemBars();\n' +
          '    }\n',
      );
      fs.writeFileSync(mainActPath, java, 'utf8');
    }
  }
}

console.log('Configured AndroidManifest, styles.xml, and MainActivity for immersive fullscreen landscape gameplay.');
