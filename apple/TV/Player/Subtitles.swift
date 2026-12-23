import UIKit

/// The text of the subtitles over the video, in the overlay of the player (between the video and its controls)
final class SubtitleLabel: UILabel {
    init() {
        super.init(frame: .zero)
        numberOfLines = 0
        textAlignment = .center
        textColor = .white
        font = HTFont.uiBold(52)
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.9
        layer.shadowRadius = 6
        layer.shadowOffset = CGSize(width: 0, height: 2)
        translatesAutoresizingMaskIntoConstraints = false
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    func attach(to view: UIView) {
        view.addSubview(self)
        NSLayoutConstraint.activate([
            centerXAnchor.constraint(equalTo: view.centerXAnchor),
            widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, multiplier: 0.8),
            bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -90),
        ])
    }
}
