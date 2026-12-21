import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

// JDK 21 kaynak dosyası modu. Yalnızca derleme makinesinde çalışır.
class AndroidTools {
    // Yerel .so dosyası yok. Android 11 ve sonrasında sıkıştırılmamış
    // resources.arsc verisi, imzalamadan önce 4 bayt sınırına yerleştirilir.
    private static void writeEntry(ByteArrayOutputStream bytes, ZipOutputStream archive,
                                   String name, byte[] data) throws IOException {
        if (name.endsWith(".so")) throw new IOException("Yerel kütüphane için ayrıca sayfa hizalaması gerekir.");
        ZipEntry entry = new ZipEntry(name);
        entry.setTime(1704067200000L);
        if ("resources.arsc".equals(name)) {
            CRC32 crc = new CRC32();
            crc.update(data);
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(data.length);
            entry.setCompressedSize(data.length);
            entry.setCrc(crc.getValue());
            int offset = bytes.size() + 30 + name.getBytes(StandardCharsets.UTF_8).length;
            if (offset % 4 != 0) {
                int padding = (4 - (offset + 6) % 4) % 4;
                entry.setExtra(ByteBuffer.allocate(6 + padding).order(ByteOrder.LITTLE_ENDIAN)
                    .putShort((short) 0xd935).putShort((short)(2 + padding)).putShort((short) 4).array());
            }
        } else {
            entry.setMethod(ZipEntry.DEFLATED);
        }
        archive.putNextEntry(entry);
        archive.write(data);
        archive.closeEntry();
    }

    private static void assemble(Path dir) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream archive = new ZipOutputStream(bytes);
             ZipFile linked = new ZipFile(dir.resolve("linked.apk").toFile())) {
            var entries = linked.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                try (var stream = linked.getInputStream(entry)) {
                    // Windows AAPT2 bazı asset adlarını "assets/www\..." biçiminde yazar.
                    writeEntry(bytes, archive, entry.getName().replace('\\','/'), stream.readAllBytes());
                }
            }
            writeEntry(bytes, archive, "classes.dex", Files.readAllBytes(dir.resolve("classes.dex")));
        }
        Files.write(dir.resolve("unsigned.apk"), bytes.toByteArray());
    }

    private static void verifyLayout(File signed) throws IOException {
        try (ZipFile zip = new ZipFile(signed)) {
            for (String entry : List.of("classes.dex", "resources.arsc", "AndroidManifest.xml",
                                        "res/layout/widget.xml")) {
                if (zip.getEntry(entry) == null) throw new IOException("Eksik dosya " + entry);
            }
            try (var dex = zip.getInputStream(zip.getEntry("classes.dex"))) {
                String classes = new String(dex.readAllBytes(), StandardCharsets.ISO_8859_1);
                for (String type : List.of("MainActivity", "FamilyWidget", "RefreshJob", "Family", "Evening", "Scanner")) {
                    if (!classes.contains("Ltr/yksim/aile/" + type + ";")) throw new IOException("Eksik APK sınıfı " + type);
                }
            }
            if (zip.getEntry("resources.arsc").getMethod() != ZipEntry.STORED)
                throw new IOException("resources.arsc sıkıştırılmış");
        }
        ByteBuffer bytes = ByteBuffer.wrap(Files.readAllBytes(signed.toPath())).order(ByteOrder.LITTLE_ENDIAN);
        int eocd = bytes.limit() - 22;
        if (bytes.getInt(eocd) != 0x06054b50) throw new IOException("ZIP son kaydı eksik");
        int count = Short.toUnsignedInt(bytes.getShort(eocd+10));
        int ptr = bytes.getInt(eocd+16);
        for (int i = 0; i < count; i++) {
            if (bytes.getInt(ptr) != 0x02014b50) throw new IOException("ZIP hatası");
            int local = bytes.getInt(ptr+42);
            if (bytes.getShort(ptr+10) == 0) {
                int dataStart = local+30+Short.toUnsignedInt(bytes.getShort(local+26))
                                       +Short.toUnsignedInt(bytes.getShort(local+28));
                if ((dataStart % 4) != 0) throw new IOException("APK hizalaması geçersiz");
            }
            ptr += 46 + Short.toUnsignedInt(bytes.getShort(ptr+28))
                      + Short.toUnsignedInt(bytes.getShort(ptr+30))
                      + Short.toUnsignedInt(bytes.getShort(ptr+32));
        }
    }

    public static void main(String[] args) throws Exception {
        Path stage = Path.of(args[0]);
        File signed = stage.resolve("YKSIM-Aile.apk").toFile();
        assemble(stage);
        char[] password = System.getenv("AILE_SIGNING_PASSWORD").toCharArray();
        KeyStore store = KeyStore.getInstance("PKCS12");
        PrivateKey key;
        try (var input = Files.newInputStream(Path.of(args[1]))) {
            store.load(input, password);
            key = (PrivateKey)store.getKey("yksimaile", password);
        } finally {
            Arrays.fill(password, '\0');
        }
        X509Certificate certificate = (X509Certificate)store.getCertificate("yksimaile");
        certificate.checkValidity();
        File previous = new File(args[2]);
        if (previous.exists()) {
            ApkVerifier.Result old = new ApkVerifier.Builder(previous).build().verify();
            if (!old.isVerified() || !old.getSignerCertificates().equals(List.of(certificate))) {
                throw new IOException("Önceki APK ile imzalar eşleşmedi.");
            }
            System.out.println("Önceki APK ile aynı imza sertifikası doğrulandı.");
        }
        var signer = new ApkSigner.SignerConfig.Builder("yksimaile", key, List.of(certificate)).build();
        new ApkSigner.Builder(List.of(signer))
            .setInputApk(stage.resolve("unsigned.apk").toFile())
            .setOutputApk(signed)
            .setMinSdkVersion(26)
            .setV1SigningEnabled(false)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .setV4SigningEnabled(false)
            .setDebuggableApkPermitted(false)
            .build().sign();
        ApkVerifier.Result result = new ApkVerifier.Builder(signed).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV2Scheme() || !result.isVerifiedUsingV3Scheme() ||
            !result.getSignerCertificates().equals(List.of(certificate))) {
            throw new IOException("APK imzası doğrulanmadı. " + result.getErrors());
        }
        verifyLayout(signed);
        System.out.println("APK v2/v3 imzaları, içerik ve kaynak hizalaması doğrulandı.");
    }
}
