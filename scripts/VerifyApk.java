import com.android.apksig.ApkVerifier;
import java.io.File;
import java.security.KeyStore;
import java.util.Arrays;

// Invoked in Java source-file mode with the Android SDK's apksigner.jar.
class VerifyApk {
    public static void main(String[] args) throws Exception {
        var result = new ApkVerifier.Builder(new File(args[0])).build().verify();
        if (!result.isVerified()) {
            throw new SecurityException("APK signature verification failed: " + result.getAllErrors());
        }
        var signers = result.getSignerCertificates();
        if (signers.size() != 1) {
            throw new SecurityException("Expected one APK signer, found " + signers.size());
        }
        var store = KeyStore.getInstance(new File(args[1]), System.getenv("KEYSTORE_PASSWORD").toCharArray());
        var expected = store.getCertificate("graft");
        if (expected == null || !store.isKeyEntry("graft")) {
            throw new SecurityException("Keystore is missing the graft signing key");
        }
        if (!Arrays.equals(expected.getEncoded(), signers.get(0).getEncoded())) {
            throw new SecurityException("Verified APK signer differs from the graft keystore certificate");
        }
    }
}
